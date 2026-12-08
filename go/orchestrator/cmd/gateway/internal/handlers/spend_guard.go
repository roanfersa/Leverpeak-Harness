package handlers

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"go.uber.org/zap"
)

// Spend guard for public demos (Leverpeak). Every cap is opt-in via env and
// disabled when unset or <= 0:
//
//	LEVERPEAK_SESSION_MAX_USD     spend of finished tasks in one session_id
//	LEVERPEAK_USER_DAILY_MAX_USD  LLM spend of one user since 00:00 UTC
//	LEVERPEAK_DAILY_MAX_USD       LLM spend of the whole deployment since 00:00 UTC
//	LEVERPEAK_MAX_RUNNING         tasks running at once across the deployment
//	LEVERPEAK_CLAUDE_ONLY=1       reject provider/model overrides that are not Anthropic
//
// When any cap is set and the spend lookup fails, the request is refused
// (fail closed): an unknown spend must not turn into an unbounded one.
type spendCaps struct {
	SessionUSD   float64
	UserDailyUSD float64
	DailyUSD     float64
	MaxRunning   int
	ClaudeOnly   bool
}

func (c spendCaps) anyMoneyCap() bool {
	return c.SessionUSD > 0 || c.UserDailyUSD > 0 || c.DailyUSD > 0 || c.MaxRunning > 0
}

func loadSpendCaps() spendCaps {
	f := func(key string) float64 {
		v, err := strconv.ParseFloat(strings.TrimSpace(os.Getenv(key)), 64)
		if err != nil || v < 0 {
			return 0
		}
		return v
	}
	running, _ := strconv.Atoi(strings.TrimSpace(os.Getenv("LEVERPEAK_MAX_RUNNING")))
	claude := strings.TrimSpace(os.Getenv("LEVERPEAK_CLAUDE_ONLY"))
	return spendCaps{
		SessionUSD:   f("LEVERPEAK_SESSION_MAX_USD"),
		UserDailyUSD: f("LEVERPEAK_USER_DAILY_MAX_USD"),
		DailyUSD:     f("LEVERPEAK_DAILY_MAX_USD"),
		MaxRunning:   running,
		ClaudeOnly:   claude == "1" || strings.EqualFold(claude, "true"),
	}
}

type spendSnapshot struct {
	SessionUSD   float64
	UserDailyUSD float64
	DailyUSD     float64
	Running      int
}

// evaluateSpend returns a user-facing reason when a cap is reached, or "".
func evaluateSpend(c spendCaps, s spendSnapshot) string {
	switch {
	case c.DailyUSD > 0 && s.DailyUSD >= c.DailyUSD:
		return fmt.Sprintf("Daily demo budget reached (US$ %.2f). Try again tomorrow.", c.DailyUSD)
	case c.UserDailyUSD > 0 && s.UserDailyUSD >= c.UserDailyUSD:
		return fmt.Sprintf("Your daily budget is used up (US$ %.2f). Try again tomorrow.", c.UserDailyUSD)
	case c.SessionUSD > 0 && s.SessionUSD >= c.SessionUSD:
		return fmt.Sprintf("This session reached its budget (US$ %.2f). Start a new session.", c.SessionUSD)
	case c.MaxRunning > 0 && s.Running >= c.MaxRunning:
		return "The desk is busy. Try again in a minute."
	}
	return ""
}

// checkClaudeOnly validates overrides when the deployment is Claude-only.
func checkClaudeOnly(c spendCaps, ctxMap map[string]interface{}) string {
	if !c.ClaudeOnly {
		return ""
	}
	if po, _ := ctxMap["provider_override"].(string); strings.TrimSpace(po) != "" && !strings.EqualFold(strings.TrimSpace(po), "anthropic") {
		return "This deployment only runs Claude models (provider_override must be anthropic)."
	}
	if mo, _ := ctxMap["model_override"].(string); strings.TrimSpace(mo) != "" && !strings.HasPrefix(strings.ToLower(strings.TrimSpace(mo)), "claude-") {
		return "This deployment only runs Claude models (model_override must be a claude-* model)."
	}
	return ""
}

func (h *TaskHandler) snapshotSpend(ctx context.Context, c spendCaps, userID, sessionID string) (spendSnapshot, error) {
	var s spendSnapshot
	if h.db == nil {
		return s, fmt.Errorf("database unavailable")
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if c.DailyUSD > 0 {
		if err := h.db.GetContext(ctx, &s.DailyUSD,
			`SELECT COALESCE(SUM(cost_usd), 0)::float8 FROM token_usage WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`); err != nil {
			return s, fmt.Errorf("daily spend: %w", err)
		}
	}
	if c.UserDailyUSD > 0 && userID != "" {
		if err := h.db.GetContext(ctx, &s.UserDailyUSD,
			`SELECT COALESCE(SUM(cost_usd), 0)::float8 FROM token_usage WHERE user_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`, userID); err != nil {
			return s, fmt.Errorf("user daily spend: %w", err)
		}
	}
	if c.SessionUSD > 0 && sessionID != "" {
		if err := h.db.GetContext(ctx, &s.SessionUSD,
			`SELECT COALESCE(SUM(total_cost_usd), 0)::float8 FROM task_executions WHERE session_id = $1`, sessionID); err != nil {
			return s, fmt.Errorf("session spend: %w", err)
		}
	}
	if c.MaxRunning > 0 {
		if err := h.db.GetContext(ctx, &s.Running,
			`SELECT COUNT(*) FROM task_executions WHERE status IN ('RUNNING', 'PENDING', 'QUEUED') AND started_at > now() - interval '30 minutes'`); err != nil {
			return s, fmt.Errorf("running tasks: %w", err)
		}
	}
	return s, nil
}

// enforceSpendGuard writes the error response and returns false when the
// request must not run.
func (h *TaskHandler) enforceSpendGuard(w http.ResponseWriter, r *http.Request, ctxMap map[string]interface{}, userID, sessionID string) bool {
	c := loadSpendCaps()
	if reason := checkClaudeOnly(c, ctxMap); reason != "" {
		h.sendError(w, reason, http.StatusBadRequest)
		return false
	}
	if !c.anyMoneyCap() {
		return true
	}
	s, err := h.snapshotSpend(r.Context(), c, userID, sessionID)
	if err != nil {
		h.logger.Error("Spend guard lookup failed; refusing task", zap.Error(err))
		h.sendError(w, "Budget check unavailable. Try again shortly.", http.StatusServiceUnavailable)
		return false
	}
	if reason := evaluateSpend(c, s); reason != "" {
		h.logger.Info("Spend guard refused task",
			zap.String("reason", reason),
			zap.Float64("daily_usd", s.DailyUSD),
			zap.Float64("user_daily_usd", s.UserDailyUSD),
			zap.Float64("session_usd", s.SessionUSD),
			zap.Int("running", s.Running))
		h.sendError(w, reason, http.StatusTooManyRequests)
		return false
	}
	return true
}
