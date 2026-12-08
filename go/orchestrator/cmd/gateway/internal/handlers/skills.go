package handlers

import (
	"encoding/json"
	"net/http"

	"github.com/roanfersa/Leverpeak-Harness/go/orchestrator/internal/skills"
	"go.uber.org/zap"
)

// SkillHandler handles skill-related HTTP requests.
type SkillHandler struct {
	registry *skills.SkillRegistry
	logger   *zap.Logger
}

// NewSkillHandler creates a new skill handler.
func NewSkillHandler(registry *skills.SkillRegistry, logger *zap.Logger) *SkillHandler {
	return &SkillHandler{
		registry: registry,
		logger:   logger,
	}
}

// ListSkills handles GET /api/v1/skills
func (h *SkillHandler) ListSkills(w http.ResponseWriter, r *http.Request) {
	category := r.URL.Query().Get("category")

	var skillList []skills.SkillSummary
	if category != "" {
		skillList = h.registry.ListByCategory(category)
	} else {
		skillList = h.registry.List()
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"skills":     skillList,
		"count":      len(skillList),
		"categories": h.registry.Categories(),
	})
}

// GetSkill handles GET /api/v1/skills/{name}
func (h *SkillHandler) GetSkill(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if name == "" {
		h.sendError(w, "Skill name is required", http.StatusBadRequest)
		return
	}

	entry, ok := h.registry.Get(name)
	if !ok {
		h.sendError(w, "Skill not found", http.StatusNotFound)
		return
	}

	// The skill body is the system prompt the agent runs with. It never leaves
	// the server, and neither does the file path it was loaded from.
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"skill": publicSkill(entry.Skill),
		"metadata": map[string]interface{}{
			"content_hash": entry.ContentHash,
			"loaded_at":    entry.LoadedAt,
		},
	})
}

// publicSkillView is what the API may show about a skill: what it is for and
// what it needs, without its prompt.
type publicSkillView struct {
	Name          string   `json:"name"`
	Version       string   `json:"version"`
	Category      string   `json:"category"`
	Description   string   `json:"description"`
	RequiresTools []string `json:"requires_tools"`
	RequiresRole  string   `json:"requires_role,omitempty"`
	BudgetMax     int      `json:"budget_max,omitempty"`
	Dangerous     bool     `json:"dangerous"`
	Enabled       bool     `json:"enabled"`
}

func publicSkill(s *skills.Skill) publicSkillView {
	if s == nil {
		return publicSkillView{}
	}
	return publicSkillView{
		Name:          s.Name,
		Version:       s.Version,
		Category:      s.Category,
		Description:   s.Description,
		RequiresTools: s.RequiresTools,
		RequiresRole:  s.RequiresRole,
		BudgetMax:     s.BudgetMax,
		Dangerous:     s.Dangerous,
		Enabled:       s.Enabled,
	}
}

// GetSkillVersions handles GET /api/v1/skills/{name}/versions
func (h *SkillHandler) GetSkillVersions(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if name == "" {
		h.sendError(w, "Skill name is required", http.StatusBadRequest)
		return
	}

	versions := h.registry.GetVersions(name)
	if len(versions) == 0 {
		h.sendError(w, "Skill not found", http.StatusNotFound)
		return
	}

	// Convert to summaries
	var summaries []skills.SkillSummary
	for _, entry := range versions {
		summaries = append(summaries, skills.SkillSummary{
			Name:          entry.Skill.Name,
			Version:       entry.Skill.Version,
			Category:      entry.Skill.Category,
			Description:   entry.Skill.Description,
			RequiresTools: entry.Skill.RequiresTools,
			Dangerous:     entry.Skill.Dangerous,
			Enabled:       entry.Skill.Enabled,
		})
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"name":     name,
		"versions": summaries,
		"count":    len(summaries),
	})
}

// sendError sends an error response.
func (h *SkillHandler) sendError(w http.ResponseWriter, message string, code int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]string{
		"error": message,
	})
}
