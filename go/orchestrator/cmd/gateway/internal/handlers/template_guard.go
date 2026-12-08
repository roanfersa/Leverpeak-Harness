package handlers

import (
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Template allowlist for the public Leverpeak deploy. Opt-in via env:
//
//	LEVERPEAK_ALLOWED_TEMPLATES      comma list of templates a task may run (e.g. "lp_campanha,lp_ajuste")
//	LEVERPEAK_ALLOWED_CONTEXT_KEYS   context inputs a task may carry besides the template (default "pedido,pacote")
//	LEVERPEAK_MAX_INPUT_CHARS        cap on each input and on the query (default 60000)
//
// With the allowlist set, a task must name one of the templates and may not
// carry any other control: no mode, skill, strategy, model, tier or budget
// override, and no context key outside the allowed inputs. Templates fix the
// models, tools and output caps per node, so the caller cannot raise them.
type templateGuard struct {
	Templates map[string]bool
	Inputs    map[string]bool
	MaxChars  int
}

func loadTemplateGuard() (templateGuard, bool) {
	raw := strings.TrimSpace(os.Getenv("LEVERPEAK_ALLOWED_TEMPLATES"))
	if raw == "" {
		return templateGuard{}, false
	}
	g := templateGuard{Templates: splitSet(raw), Inputs: splitSet("pedido,pacote"), MaxChars: 60000}
	if keys := strings.TrimSpace(os.Getenv("LEVERPEAK_ALLOWED_CONTEXT_KEYS")); keys != "" {
		g.Inputs = splitSet(keys)
	}
	if n, err := strconv.Atoi(strings.TrimSpace(os.Getenv("LEVERPEAK_MAX_INPUT_CHARS"))); err == nil && n > 0 {
		g.MaxChars = n
	}
	return g, len(g.Templates) > 0
}

func splitSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out[p] = true
		}
	}
	return out
}

// check returns a user-facing reason when the request must be refused, or "".
func (g templateGuard) check(req *TaskRequest) string {
	switch {
	case req.Mode != "", req.Skill != "", req.ModelTier != "", req.ModelOverride != "", req.ProviderOverride != "",
		req.ResearchStrategy != "", req.MaxIterations != nil, req.MaxConcurrentAgents != nil, req.EnableVerification != nil:
		return "This deployment runs fixed templates: mode, skill, model and strategy controls are not accepted."
	}
	if utf8.RuneCountInString(req.Query) > g.MaxChars {
		return fmt.Sprintf("Query too long (max %d characters).", g.MaxChars)
	}
	name := ""
	for _, key := range []string{"template", "template_name"} {
		if v, ok := req.Context[key]; ok {
			s, isStr := v.(string)
			if !isStr || strings.TrimSpace(s) == "" {
				return "context." + key + " must be a template name."
			}
			if name != "" && strings.TrimSpace(s) != name {
				return "context.template and context.template_name disagree."
			}
			name = strings.TrimSpace(s)
		}
	}
	if !g.Templates[name] {
		return "This deployment only runs these templates: " + strings.Join(sortedKeys(g.Templates), ", ") + "."
	}
	for key, v := range req.Context {
		if key == "template" || key == "template_name" {
			continue
		}
		if !g.Inputs[key] {
			return fmt.Sprintf("context.%s is not accepted here (allowed inputs: %s).", key, strings.Join(sortedKeys(g.Inputs), ", "))
		}
		s, isStr := v.(string)
		if !isStr {
			return fmt.Sprintf("context.%s must be text.", key)
		}
		if utf8.RuneCountInString(s) > g.MaxChars {
			return fmt.Sprintf("context.%s too long (max %d characters).", key, g.MaxChars)
		}
	}
	return ""
}

func sortedKeys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
