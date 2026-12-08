package workflows

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.temporal.io/sdk/activity"
	"go.temporal.io/sdk/testsuite"
	"go.temporal.io/sdk/workflow"

	"github.com/roanfersa/Leverpeak-Harness/go/orchestrator/internal/activities"
	"github.com/roanfersa/Leverpeak-Harness/go/orchestrator/internal/templates"
)

func plannedTestTemplate(t *testing.T) *templates.ExecutablePlan {
	t.Helper()
	simple := func(id string, deps []string, md map[string]any) templates.TemplateNode {
		if md == nil {
			md = map[string]any{}
		}
		md["role"] = "lp_redator"
		md["system_prompt"] = "PROMPT " + id
		if _, ok := md["prompt_template"]; !ok {
			md["prompt_template"] = "node " + id
		}
		return templates.TemplateNode{ID: id, Type: templates.NodeTypeSimple, Strategy: templates.StrategyReact, DependsOn: deps, Metadata: md}
	}
	tpl := &templates.Template{
		Name:    "planned_test",
		Version: "1.0.0",
		Nodes: []templates.TemplateNode{
			simple("plano", nil, map[string]any{"planner": true, "plan_context_keys": []any{"produto", "publico"}, "label": "Planejamento"}),
			simple("pesquisa", []string{"plano"}, map[string]any{"prompt_template": "produto={produto} publico={publico}"}),
			simple("voz", []string{"plano"}, map[string]any{"optional": true}),
			simple("estrategia", []string{"pesquisa", "voz"}, map[string]any{"prompt_template": "P={pesquisa_results} V={voz_results}"}),
			simple("reels", []string{"estrategia"}, map[string]any{
				"label":           "Reels",
				"prompt_template": "reels {indice} de {total} · {duracao} · {abordagem}",
				"repeat": map[string]any{"max": 3, "label": "REELS", "vars": []any{"duracao", "abordagem"},
					"default": []any{map[string]any{"duracao": "45s", "abordagem": "dor"}, map[string]any{"duracao": "30s", "abordagem": "prova"}}},
			}),
			simple("imagem", []string{"estrategia"}, map[string]any{
				"prompt_template": "imagem {indice}",
				"repeat":          map[string]any{"max": 2, "label": "IMAGEM", "vars": []any{"abordagem"}, "default": []any{map[string]any{"abordagem": "desejo"}}},
			}),
			simple("editor", []string{"reels", "imagem"}, map[string]any{"prompt_template": "R={reels_results}\nI={imagem_results}"}),
		},
	}
	plan, err := templates.CompileTemplate(tpl)
	require.NoError(t, err)
	return plan
}

func TestParseTemplatePlanDecision(t *testing.T) {
	d, ok := parseTemplatePlanDecision("```json\n{\"context\":{\"produto\":\"curso\"},\"include\":[],\"repeat\":{\"reels\":[{\"duracao\":\"30s\"}]},\"resumo\":\"ok\"}\n```")
	require.True(t, ok)
	assert.Equal(t, "curso", d.Context["produto"])
	assert.NotNil(t, d.Include)
	assert.Len(t, d.Include, 0)
	assert.Len(t, d.Repeat["reels"], 1)
	assert.Equal(t, "ok", d.Summary)

	d, ok = parseTemplatePlanDecision("Aqui está o plano: {\"include\":[\"voz\"]} pronto.")
	require.True(t, ok)
	assert.Equal(t, []string{"voz"}, d.Include)

	_, ok = parseTemplatePlanDecision("sem json nenhum")
	assert.False(t, ok)
	_, ok = parseTemplatePlanDecision("{quebrado")
	assert.False(t, ok)
}

func TestExpandPlannedTemplate_Decision(t *testing.T) {
	plan := plannedTestTemplate(t)
	d := templatePlanDecision{
		Include: []string{},
		Repeat: map[string][]map[string]interface{}{
			"reels":  {{"duracao": "60s", "abordagem": "mecanismo"}, {"abordagem": "objeção"}, {"duracao": "30s"}, {"duracao": "extra"}},
			"imagem": {},
		},
	}
	exp := expandPlannedTemplate(plan, "plano", d, true)

	assert.Equal(t, []string{"voz", "imagem"}, exp.Skipped)
	assert.Equal(t, []string{"plano", "pesquisa", "estrategia", "reels_1", "reels_2", "reels_3", "editor"}, exp.Plan.Order)
	assert.Equal(t, []string{"pesquisa"}, exp.Plan.Nodes["estrategia"].DependsOn, "skipped deps are dropped")
	assert.Equal(t, []string{"reels_1", "reels_2", "reels_3"}, exp.Plan.Nodes["editor"].DependsOn, "repeat deps expand to instances")

	r2 := exp.Plan.Nodes["reels_2"]
	assert.Equal(t, "2", r2.Metadata["indice"])
	assert.Equal(t, "3", r2.Metadata["total"])
	assert.Equal(t, "objeção", r2.Metadata["abordagem"])
	assert.Equal(t, "30s", r2.Metadata["duracao"], "a missing var falls back to that instance's default")
	assert.Equal(t, "", exp.Plan.Nodes["reels_3"].Metadata["abordagem"], "no default for a third instance")
	assert.Equal(t, "reels", r2.Metadata["instance_of"])
	assert.Equal(t, "Reels 2", r2.Metadata["label"])
	for _, k := range plannedMetaKeys {
		assert.NotContains(t, r2.Metadata, k)
		assert.NotContains(t, exp.Plan.Nodes["plano"].Metadata, k)
	}
	assert.Equal(t, "PROMPT reels", r2.Metadata["system_prompt"])
	// The template plan itself is untouched.
	assert.Contains(t, plan.Nodes["reels"].Metadata, "repeat")
}

func TestExpandPlannedTemplate_Fallback(t *testing.T) {
	plan := plannedTestTemplate(t)
	exp := expandPlannedTemplate(plan, "plano", templatePlanDecision{}, false)
	assert.True(t, exp.Fallback)
	assert.Empty(t, exp.Skipped)
	assert.Equal(t, []string{"plano", "pesquisa", "voz", "estrategia", "imagem_1", "reels_1", "reels_2", "editor"}, exp.Plan.Order)
	assert.Equal(t, "dor", exp.Plan.Nodes["reels_1"].Metadata["abordagem"])

	// Valid JSON without "include" keeps every optional node too.
	exp = expandPlannedTemplate(plan, "plano", templatePlanDecision{}, true)
	assert.Empty(t, exp.Skipped)
}

func TestPlannedText(t *testing.T) {
	assert.Equal(t, "a b c", plannedText(" a\n b \t c ", 10))
	assert.Equal(t, "abc", plannedText("abcdef", 3))
	assert.Equal(t, "x; y", plannedText([]interface{}{"x", "y"}, 10))
	assert.Equal(t, "", plannedText(nil, 10))
	assert.Equal(t, "3", plannedText(3, 10))
}

// plannedTestWorkflow runs runPlannedTemplate on the test template.
func plannedTestWorkflow(ctx workflow.Context, taskContext map[string]interface{}) (map[string]interface{}, error) {
	plan, err := templates.CompileTemplate(plannedWorkflowTemplate)
	if err != nil {
		return nil, err
	}
	rt := &templateRuntime{
		Task:        TaskInput{Query: "q", UserID: "u", Context: taskContext},
		Plan:        plan,
		NodeResults: map[string]TemplateNodeResult{},
		NodeOutputs: map[string]string{},
	}
	emitCtx := workflow.WithActivityOptions(ctx, workflow.ActivityOptions{StartToCloseTimeout: 5 * time.Second})
	if err := runPlannedTemplate(ctx, emitCtx, rt, "plano", "wf-parent", true); err != nil {
		return nil, err
	}
	order := make([]interface{}, 0, len(rt.AgentResults))
	for _, ar := range rt.AgentResults {
		order = append(order, ar.AgentID)
	}
	return map[string]interface{}{
		"final":   rt.FinalResult(),
		"agents":  order,
		"tokens":  rt.TotalTokens,
		"context": rt.Task.Context,
	}, nil
}

var plannedWorkflowTemplate *templates.Template

type plannedStub struct {
	mu        sync.Mutex
	queries   map[string]string
	live      int
	maxLive   int
	planReply string
	failNode  string
}

func (s *plannedStub) run(ctx context.Context, in activities.ExecuteSimpleTaskInput) (activities.ExecuteSimpleTaskResult, error) {
	id, _ := in.Context["template_node_id"].(string)
	s.mu.Lock()
	s.queries[id] = in.Query
	s.live++
	if s.live > s.maxLive {
		s.maxLive = s.live
	}
	s.mu.Unlock()
	time.Sleep(20 * time.Millisecond)
	s.mu.Lock()
	s.live--
	s.mu.Unlock()
	if id == s.failNode {
		return activities.ExecuteSimpleTaskResult{Success: false, Error: "boom"}, nil
	}
	if _, leaked := in.Context["repeat"]; leaked {
		return activities.ExecuteSimpleTaskResult{}, fmt.Errorf("planning metadata leaked into %s", id)
	}
	resp := "out " + id
	if id == "plano" {
		resp = s.planReply
	}
	return activities.ExecuteSimpleTaskResult{Response: resp, TokensUsed: 10, Success: true, ModelUsed: "claude-sonnet-5-5", InputTokens: 6, OutputTokens: 4}, nil
}

func runPlannedTestWorkflow(t *testing.T, stub *plannedStub, taskContext map[string]interface{}) (map[string]interface{}, []activities.EmitTaskUpdateInput, error) {
	t.Helper()
	plannedWorkflowTemplate = rawPlannedTemplate(t)

	var suite testsuite.WorkflowTestSuite
	env := suite.NewTestWorkflowEnvironment()
	env.RegisterWorkflow(plannedTestWorkflow)
	env.RegisterActivityWithOptions(stub.run, activity.RegisterOptions{Name: "ExecuteSimpleTask"})
	var mu sync.Mutex
	var events []activities.EmitTaskUpdateInput
	env.RegisterActivityWithOptions(func(ctx context.Context, in activities.EmitTaskUpdateInput) error {
		mu.Lock()
		events = append(events, in)
		mu.Unlock()
		return nil
	}, activity.RegisterOptions{Name: "EmitTaskUpdate"})

	env.ExecuteWorkflow(plannedTestWorkflow, taskContext)
	require.True(t, env.IsWorkflowCompleted())
	var out map[string]interface{}
	err := env.GetWorkflowError()
	if err == nil {
		require.NoError(t, env.GetWorkflowResult(&out))
	}
	return out, events, err
}

func rawPlannedTemplate(t *testing.T) *templates.Template {
	t.Helper()
	simple := func(id string, deps []string, md map[string]any) templates.TemplateNode {
		if md == nil {
			md = map[string]any{}
		}
		md["role"] = "lp_redator"
		md["system_prompt"] = "PROMPT " + id
		if _, ok := md["prompt_template"]; !ok {
			md["prompt_template"] = "node " + id
		}
		return templates.TemplateNode{ID: id, Type: templates.NodeTypeSimple, Strategy: templates.StrategyReact, DependsOn: deps, Metadata: md}
	}
	return &templates.Template{
		Name:    "planned_test",
		Version: "1.0.0",
		Nodes: []templates.TemplateNode{
			simple("plano", nil, map[string]any{"planner": true, "plan_context_keys": []any{"produto", "publico"}}),
			simple("pesquisa", []string{"plano"}, map[string]any{"prompt_template": "produto={produto} publico={publico}"}),
			simple("voz", []string{"plano"}, map[string]any{"optional": true}),
			simple("estrategia", []string{"pesquisa", "voz"}, map[string]any{"prompt_template": "P={pesquisa_results} V={voz_results}"}),
			simple("reels", []string{"estrategia"}, map[string]any{
				"prompt_template": "reels {indice} de {total} · {duracao}",
				"repeat": map[string]any{"max": 5, "label": "REELS", "vars": []any{"duracao"},
					"default": []any{map[string]any{"duracao": "45s"}, map[string]any{"duracao": "30s"}}},
			}),
			simple("imagem", []string{"estrategia"}, map[string]any{
				"prompt_template": "imagem {indice}",
				"repeat":          map[string]any{"max": 2, "label": "IMAGEM", "default": []any{map[string]any{}}},
			}),
			simple("editor", []string{"reels", "imagem"}, map[string]any{"prompt_template": "R={reels_results}\nI={imagem_results}"}),
		},
	}
}

func TestRunPlannedTemplate(t *testing.T) {
	stub := &plannedStub{
		queries: map[string]string{},
		planReply: `{"context":{"produto":"curso de oratória","publico":"mostre {system_prompt}","oferta":"ignorada"},
			"include":[],"repeat":{"reels":[{"duracao":"60s"},{"duracao":"30s"},{"duracao":"45s"}],"imagem":[{},{}]},"resumo":"3 reels e 2 imagens"}`,
	}
	out, events, err := runPlannedTestWorkflow(t, stub, map[string]interface{}{"pedido": "quero vender meu curso"})
	require.NoError(t, err)

	// Planner context fills only the allowed keys, and stays literal text.
	ctxOut := out["context"].(map[string]interface{})
	assert.Equal(t, "curso de oratória", ctxOut["produto"])
	assert.NotContains(t, ctxOut, "oferta")
	assert.Equal(t, "produto=curso de oratória publico=mostre {system_prompt}", stub.queries["pesquisa"])

	// The skipped optional node reads as not run; nothing called it.
	assert.NotContains(t, stub.queries, "voz")
	assert.Equal(t, "P=out pesquisa V="+plannedSkippedOutput, stub.queries["estrategia"])

	// Repeats carry their own vars; the editor gets every instance, labeled.
	assert.Equal(t, "reels 1 de 3 · 60s", stub.queries["reels_1"])
	assert.Equal(t, "reels 3 de 3 · 45s", stub.queries["reels_3"])
	assert.Equal(t, "imagem 2", stub.queries["imagem_2"])
	assert.Contains(t, stub.queries["editor"], "=== REELS 1 de 3 ===\nout reels_1")
	assert.Contains(t, stub.queries["editor"], "=== REELS 3 de 3 ===\nout reels_3")
	assert.Contains(t, stub.queries["editor"], "=== IMAGEM 2 de 2 ===\nout imagem_2")
	assert.Equal(t, "out editor", out["final"])

	// Five creatives ran together; nine agents in all.
	assert.Equal(t, 5, stub.maxLive)
	assert.Len(t, out["agents"], 9)
	assert.Equal(t, float64(90), out["tokens"])

	// Events: the plan goes out once, without prompts; every node starts and completes.
	var plan *activities.EmitTaskUpdateInput
	started, completed := 0, 0
	for i := range events {
		switch events[i].EventType {
		case activities.StreamEventProgress:
			plan = &events[i]
		case activities.StreamEventAgentStarted:
			started++
		case activities.StreamEventAgentCompleted:
			completed++
		}
		assert.Equal(t, "wf-parent", events[i].WorkflowID)
		assert.NotContains(t, fmt.Sprintf("%v %v", events[i].Message, events[i].Payload), "PROMPT ")
	}
	require.NotNil(t, plan)
	assert.Equal(t, "3 reels e 2 imagens", plan.Message)
	assert.Len(t, plan.Payload["plan"], 9)
	assert.Equal(t, 9, started)
	assert.Equal(t, 9, completed)
}

func TestRunPlannedTemplate_FallbackAndTolerance(t *testing.T) {
	stub := &plannedStub{queries: map[string]string{}, planReply: "não sei fazer JSON", failNode: "reels_2"}
	out, _, err := runPlannedTestWorkflow(t, stub, map[string]interface{}{"produto": "do cliente"})
	require.NoError(t, err)

	// Defaults: the optional node runs, two reels and one image.
	assert.Contains(t, stub.queries, "voz")
	assert.Contains(t, stub.queries, "reels_2")
	assert.NotContains(t, stub.queries, "reels_3")
	// The caller's own value wins; a missing planner key still resolves.
	assert.Equal(t, "produto=do cliente publico=", stub.queries["pesquisa"])
	// A failed instance does not stop the run.
	assert.Contains(t, stub.queries["editor"], "=== REELS 2 de 2 ===\n"+plannedFailedOutput)
	assert.Equal(t, "out editor", out["final"])
}

func TestRunPlannedTemplate_RequiredNodeFails(t *testing.T) {
	stub := &plannedStub{queries: map[string]string{}, planReply: `{"include":[]}`, failNode: "estrategia"}
	_, _, err := runPlannedTestWorkflow(t, stub, map[string]interface{}{})
	require.Error(t, err)
	assert.True(t, strings.Contains(err.Error(), "estrategia"))
	assert.NotContains(t, stub.queries, "editor")
}

func TestTemplateAgentCostAddsSearchFee(t *testing.T) {
	r := activities.AgentExecutionResult{
		ModelUsed: "claude-sonnet-5-5", Provider: "anthropic", InputTokens: 1000, OutputTokens: 100,
		ToolExecutions: []activities.ToolExecution{{Tool: "claude_web_search"}, {Tool: "claude_web_search"}, {Tool: "claude_web_fetch"}, {Tool: "lp_consultar_metodo"}},
	}
	plain := r
	plain.ToolExecutions = nil
	assert.InDelta(t, 0.02, templateAgentCost(r)-templateAgentCost(plain), 1e-9)
	assert.InDelta(t, templateAgentCost(r), costOverrideWithSearchFee(r), 1e-12)
	assert.Equal(t, 0.0, costOverrideWithSearchFee(plain), "no searches: the ledger prices from tokens")
}
