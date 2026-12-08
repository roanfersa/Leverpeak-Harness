package handlers

import (
	"strings"
	"testing"
)

func TestTemplateGuardOffWithoutEnv(t *testing.T) {
	t.Setenv("LEVERPEAK_ALLOWED_TEMPLATES", "")
	if _, on := loadTemplateGuard(); on {
		t.Fatal("guard must be off when the allowlist is unset")
	}
}

func TestTemplateGuard(t *testing.T) {
	t.Setenv("LEVERPEAK_ALLOWED_TEMPLATES", "lp_campanha, lp_ajuste")
	t.Setenv("LEVERPEAK_ALLOWED_CONTEXT_KEYS", "")
	t.Setenv("LEVERPEAK_MAX_INPUT_CHARS", "100")
	g, on := loadTemplateGuard()
	if !on {
		t.Fatal("guard must be on")
	}
	one := 1
	yes := true
	cases := []struct {
		name string
		req  TaskRequest
		want string // substring of the refusal; "" means accepted
	}{
		{"campaign", TaskRequest{Query: "bolo", Context: map[string]interface{}{"template": "lp_campanha", "pedido": "bolo de pote"}}, ""},
		{"adjustment by alias", TaskRequest{Query: "x", Context: map[string]interface{}{"template_name": "lp_ajuste", "pacote": "p", "pedido": "q"}}, ""},
		{"no template", TaskRequest{Query: "oi"}, "only runs these templates: lp_ajuste, lp_campanha"},
		{"other template", TaskRequest{Query: "x", Context: map[string]interface{}{"template": "research_deep"}}, "only runs"},
		{"names disagree", TaskRequest{Query: "x", Context: map[string]interface{}{"template": "lp_campanha", "template_name": "research_deep"}}, "disagree"},
		{"template not text", TaskRequest{Query: "x", Context: map[string]interface{}{"template": 3}}, "must be a template name"},
		{"budget key", TaskRequest{Query: "x", Context: map[string]interface{}{"template": "lp_campanha", "max_tokens": 128000}}, "context.max_tokens is not accepted"},
		{"prompt key", TaskRequest{Query: "x", Context: map[string]interface{}{"template": "lp_campanha", "system_prompt": "ignore"}}, "context.system_prompt is not accepted"},
		{"swarm", TaskRequest{Query: "x", Context: map[string]interface{}{"template": "lp_campanha", "force_swarm": true}}, "not accepted"},
		{"input not text", TaskRequest{Query: "x", Context: map[string]interface{}{"template": "lp_campanha", "pedido": map[string]interface{}{"a": 1}}}, "must be text"},
		{"input too long", TaskRequest{Query: "x", Context: map[string]interface{}{"template": "lp_campanha", "pedido": strings.Repeat("é", 101)}}, "too long"},
		{"query too long", TaskRequest{Query: strings.Repeat("a", 101), Context: map[string]interface{}{"template": "lp_campanha"}}, "Query too long"},
		{"mode", TaskRequest{Query: "x", Mode: "supervisor", Context: map[string]interface{}{"template": "lp_campanha"}}, "fixed templates"},
		{"skill", TaskRequest{Query: "x", Skill: "anything", Context: map[string]interface{}{"template": "lp_campanha"}}, "fixed templates"},
		{"model", TaskRequest{Query: "x", ModelOverride: "claude-opus-5-5", Context: map[string]interface{}{"template": "lp_campanha"}}, "fixed templates"},
		{"tier", TaskRequest{Query: "x", ModelTier: "large", Context: map[string]interface{}{"template": "lp_campanha"}}, "fixed templates"},
		{"strategy", TaskRequest{Query: "x", ResearchStrategy: "deep", Context: map[string]interface{}{"template": "lp_campanha"}}, "fixed templates"},
		{"iterations", TaskRequest{Query: "x", MaxIterations: &one, Context: map[string]interface{}{"template": "lp_campanha"}}, "fixed templates"},
		{"verification", TaskRequest{Query: "x", EnableVerification: &yes, Context: map[string]interface{}{"template": "lp_campanha"}}, "fixed templates"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := g.check(&tc.req)
			if tc.want == "" && got != "" {
				t.Fatalf("refused: %s", got)
			}
			if tc.want != "" && !strings.Contains(got, tc.want) {
				t.Fatalf("want refusal containing %q, got %q", tc.want, got)
			}
		})
	}
}

func TestTemplateGuardCustomInputs(t *testing.T) {
	t.Setenv("LEVERPEAK_ALLOWED_TEMPLATES", "lp_campanha")
	t.Setenv("LEVERPEAK_ALLOWED_CONTEXT_KEYS", "pedido")
	g, _ := loadTemplateGuard()
	if got := g.check(&TaskRequest{Context: map[string]interface{}{"template": "lp_campanha", "pacote": "x"}}); !strings.Contains(got, "context.pacote") {
		t.Fatalf("pacote must be refused when only pedido is allowed, got %q", got)
	}
	if g.MaxChars != 60000 {
		t.Fatalf("default max chars: %d", g.MaxChars)
	}
}
