package handlers

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/roanfersa/Leverpeak-Harness/go/orchestrator/internal/skills"
	"go.uber.org/zap"
)

// The skill body is an agent's system prompt: the API must describe a skill
// without ever returning its body or the path it was loaded from.
func TestGetSkill_DoesNotExposePromptOrPath(t *testing.T) {
	dir := t.TempDir()
	const secret = "INSTRUCAO-SECRETA-DO-PLAYBOOK"
	body := "---\nname: playbook-teste\nversion: 1.0.0\ncategory: campanha\ndescription: Playbook de teste\nrequires_role: writer\nbudget_max: 4000\nenabled: true\n---\n\n" + secret + "\n"
	if err := os.WriteFile(filepath.Join(dir, "playbook-teste.md"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}

	reg := skills.NewRegistry()
	if err := reg.LoadDirectory(dir); err != nil {
		t.Fatal(err)
	}
	if err := reg.Finalize(); err != nil {
		t.Fatal(err)
	}

	h := NewSkillHandler(reg, zap.NewNop())
	req := httptest.NewRequest(http.MethodGet, "/api/v1/skills/playbook-teste", nil)
	req.SetPathValue("name", "playbook-teste")
	rec := httptest.NewRecorder()
	h.GetSkill(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	got := rec.Body.String()
	if strings.Contains(got, secret) {
		t.Fatalf("response exposes the skill body: %s", got)
	}
	if strings.Contains(got, dir) || strings.Contains(got, "source_path") {
		t.Fatalf("response exposes the skill file path: %s", got)
	}
	for _, want := range []string{`"name":"playbook-teste"`, `"description":"Playbook de teste"`, `"requires_role":"writer"`} {
		if !strings.Contains(got, want) {
			t.Fatalf("response missing %s: %s", want, got)
		}
	}
}
