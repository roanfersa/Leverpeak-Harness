package handlers

import (
	"net/http"
	"net/http/httptest"
	"regexp"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/jmoiron/sqlx"
	"go.uber.org/zap"
)

func TestEvaluateSpend(t *testing.T) {
	caps := spendCaps{SessionUSD: 1, UserDailyUSD: 3, DailyUSD: 10, MaxRunning: 2}
	cases := []struct {
		name string
		s    spendSnapshot
		want bool
	}{
		{"under every cap", spendSnapshot{SessionUSD: 0.5, UserDailyUSD: 1, DailyUSD: 2, Running: 1}, false},
		{"daily reached", spendSnapshot{DailyUSD: 10}, true},
		{"user daily reached", spendSnapshot{UserDailyUSD: 3.01}, true},
		{"session reached", spendSnapshot{SessionUSD: 1}, true},
		{"too many running", spendSnapshot{Running: 2}, true},
	}
	for _, tc := range cases {
		if got := evaluateSpend(caps, tc.s) != ""; got != tc.want {
			t.Errorf("%s: blocked=%v, want %v", tc.name, got, tc.want)
		}
	}
	if evaluateSpend(spendCaps{}, spendSnapshot{DailyUSD: 1e9, Running: 1e6}) != "" {
		t.Error("zero caps must never block")
	}
}

func TestCheckClaudeOnly(t *testing.T) {
	on := spendCaps{ClaudeOnly: true}
	if checkClaudeOnly(on, map[string]interface{}{"provider_override": "openai"}) == "" {
		t.Error("openai provider must be refused")
	}
	if checkClaudeOnly(on, map[string]interface{}{"model_override": "gpt-5"}) == "" {
		t.Error("non-claude model must be refused")
	}
	if r := checkClaudeOnly(on, map[string]interface{}{"provider_override": "Anthropic", "model_override": "claude-opus-5-5"}); r != "" {
		t.Errorf("claude override refused: %s", r)
	}
	if checkClaudeOnly(spendCaps{}, map[string]interface{}{"provider_override": "openai"}) != "" {
		t.Error("guard off must allow any provider")
	}
}

func TestEnforceSpendGuard_BlocksWhenDailyCapReached(t *testing.T) {
	t.Setenv("LEVERPEAK_DAILY_MAX_USD", "5")
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mock.ExpectQuery(regexp.QuoteMeta("FROM token_usage WHERE created_at")).
		WillReturnRows(sqlmock.NewRows([]string{"sum"}).AddRow(5.2))

	h := &TaskHandler{db: sqlx.NewDb(db, "sqlmock"), logger: zap.NewNop()}
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/api/v1/tasks", nil)
	if h.enforceSpendGuard(w, r, map[string]interface{}{}, "u", "s") {
		t.Fatal("expected the guard to refuse the task")
	}
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", w.Code)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Error(err)
	}
}

func TestEnforceSpendGuard_FailsClosedOnLookupError(t *testing.T) {
	t.Setenv("LEVERPEAK_SESSION_MAX_USD", "1")
	h := &TaskHandler{logger: zap.NewNop()} // no database
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/api/v1/tasks", nil)
	if h.enforceSpendGuard(w, r, map[string]interface{}{}, "u", "s") {
		t.Fatal("expected the guard to refuse when spend is unknown")
	}
	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503", w.Code)
	}
}

func TestEnforceSpendGuard_NoCapsNoQueries(t *testing.T) {
	h := &TaskHandler{logger: zap.NewNop()}
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/api/v1/tasks", nil)
	if !h.enforceSpendGuard(w, r, map[string]interface{}{}, "u", "s") {
		t.Fatalf("guard without caps must allow; got %d %s", w.Code, w.Body.String())
	}
}
