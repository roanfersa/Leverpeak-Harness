package workflows

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"go.temporal.io/sdk/temporal"
	"go.temporal.io/sdk/workflow"

	"github.com/roanfersa/Leverpeak-Harness/go/orchestrator/internal/activities"
	"github.com/roanfersa/Leverpeak-Harness/go/orchestrator/internal/templates"
)

// Planned templates.
//
// A template whose first node has metadata.planner=true is run as a plan
// rather than a fixed list. The planner node runs alone and answers with JSON:
//
//	{"context": {...}, "include": ["optional_node", ...],
//	 "repeat": {"node": [{"var": "value"}, ...]}, "resumo": "..."}
//
// From that answer the workflow
//   - copies the keys listed in the planner's plan_context_keys into the task
//     context (never over a value the caller already sent);
//   - drops optional nodes (metadata.optional) the planner left out;
//   - clones repeatable nodes (metadata.repeat) once per requested instance,
//     as node_1..node_N, each with its own {indice}, {total} and repeat.vars;
//   - runs every node as soon as its dependencies are done, several at once.
//
// A dependent of a skipped node reads "(etapa não executada)" for its
// {node_results}; a dependent of a repeated node reads all instances joined.
// If the planner's JSON cannot be read, the template's defaults apply: every
// optional node and each repeat.default list.

const (
	plannedSkippedOutput = "(etapa não executada)"
	plannedFailedOutput  = "(etapa não concluída)"
	plannedMaxParallel   = 5
	plannedMaxVarChars   = 300
	plannedMaxCtxChars   = 4000
)

// plannedMetaKeys configure planning and are not passed on to the agents.
var plannedMetaKeys = []string{"planner", "plan_context_keys", "optional", "repeat"}

type templatePlanDecision struct {
	Context map[string]interface{}              `json:"context"`
	Include []string                            `json:"include"`
	Repeat  map[string][]map[string]interface{} `json:"repeat"`
	Summary string                              `json:"resumo"`
}

type templateRepeatSpec struct {
	Max     int
	Label   string
	Vars    []string
	Default []map[string]interface{}
}

// plannerNodeID returns the planner node of a planned template, or "".
func plannerNodeID(plan *templates.ExecutablePlan) string {
	for _, id := range plan.Order {
		node := plan.Nodes[id]
		if boolValue(node.Metadata["planner"]) && len(node.DependsOn) == 0 {
			return id
		}
	}
	return ""
}

// parseTemplatePlanDecision reads the planner's JSON, tolerating a code fence
// or stray text around the object.
func parseTemplatePlanDecision(raw string) (templatePlanDecision, bool) {
	var d templatePlanDecision
	s := stripMarkdownJSONWrapper(strings.TrimSpace(raw))
	start, end := strings.Index(s, "{"), strings.LastIndex(s, "}")
	if start < 0 || end <= start {
		return d, false
	}
	if err := json.Unmarshal([]byte(s[start:end+1]), &d); err != nil {
		return templatePlanDecision{}, false
	}
	return d, true
}

func repeatSpecOf(node templates.ExecutableNode) (templateRepeatSpec, bool) {
	raw := mapStringInterface(node.Metadata["repeat"])
	if raw == nil {
		return templateRepeatSpec{}, false
	}
	spec := templateRepeatSpec{Max: 1, Label: node.ID, Vars: stringSlice(raw["vars"])}
	if n, ok := toInt(raw["max"]); ok && n > 0 {
		spec.Max = n
	}
	if l, ok := raw["label"].(string); ok && strings.TrimSpace(l) != "" {
		spec.Label = strings.TrimSpace(l)
	}
	if list, ok := raw["default"].([]interface{}); ok {
		for _, item := range list {
			spec.Default = append(spec.Default, mapStringInterface(item))
		}
	}
	return spec, true
}

// plannedText turns a planner value into one clean line of at most max runes.
func plannedText(v interface{}, max int) string {
	var s string
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		s = x
	case []interface{}:
		parts := make([]string, 0, len(x))
		for _, p := range x {
			if t := plannedText(p, max); t != "" {
				parts = append(parts, t)
			}
		}
		s = strings.Join(parts, "; ")
	default:
		s = fmt.Sprintf("%v", x)
	}
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > max {
		s = string(r[:max])
	}
	return s
}

// plannedContext returns the planner's context values for the allowed keys.
// Every allowed key is present so its placeholder always resolves.
func plannedContext(planner templates.ExecutableNode, d templatePlanDecision) map[string]string {
	out := map[string]string{}
	for _, key := range stringSlice(planner.Metadata["plan_context_keys"]) {
		out[key] = plannedText(d.Context[key], plannedMaxCtxChars)
	}
	return out
}

type plannedExpansion struct {
	Plan      *templates.ExecutablePlan
	Skipped   []string            // template node ids that will not run
	Instances map[string][]string // repeated node id -> instance ids, in order
	Fallback  bool                // planner JSON unreadable: defaults applied
}

// expandPlannedTemplate applies the planner's decision to the template plan.
func expandPlannedTemplate(plan *templates.ExecutablePlan, plannerID string, d templatePlanDecision, ok bool) plannedExpansion {
	exp := plannedExpansion{Instances: map[string][]string{}, Fallback: !ok}
	included := map[string]bool{}
	for _, id := range d.Include {
		included[strings.TrimSpace(id)] = true
	}
	skipped := map[string]bool{}

	out := &templates.ExecutablePlan{
		TemplateName:    plan.TemplateName,
		TemplateVersion: plan.TemplateVersion,
		Defaults:        plan.Defaults,
		Nodes:           make(map[string]templates.ExecutableNode, len(plan.Nodes)),
		Adjacency:       make(map[string][]string, len(plan.Nodes)),
		Checksum:        plan.Checksum,
	}

	expandDeps := func(deps []string) []string {
		var res []string
		for _, dep := range deps {
			if skipped[dep] {
				continue
			}
			if inst, ok := exp.Instances[dep]; ok {
				res = append(res, inst...)
				continue
			}
			res = append(res, dep)
		}
		return res
	}
	add := func(n templates.ExecutableNode) {
		out.Nodes[n.ID] = n
		out.Order = append(out.Order, n.ID)
		out.Adjacency[n.ID] = nil
		for _, dep := range n.DependsOn {
			out.Adjacency[dep] = append(out.Adjacency[dep], n.ID)
		}
	}

	for _, id := range plan.Order {
		node := plan.Nodes[id]
		if id != plannerID && boolValue(node.Metadata["optional"]) && ok && d.Include != nil && !included[id] {
			skipped[id] = true
			exp.Skipped = append(exp.Skipped, id)
			continue
		}
		spec, repeated := repeatSpecOf(node)
		if !repeated || id == plannerID {
			n := node
			n.Metadata = plannedNodeMetadata(node.Metadata)
			n.DependsOn = expandDeps(node.DependsOn)
			add(n)
			continue
		}
		wanted, given := d.Repeat[id]
		if !ok || !given {
			wanted = spec.Default
		}
		if len(wanted) > spec.Max {
			wanted = wanted[:spec.Max]
		}
		if len(wanted) == 0 {
			skipped[id] = true
			exp.Skipped = append(exp.Skipped, id)
			continue
		}
		deps := expandDeps(node.DependsOn)
		var ids []string
		for i, vars := range wanted {
			inst := node
			inst.ID = fmt.Sprintf("%s_%d", id, i+1)
			inst.DependsOn = append([]string(nil), deps...)
			md := plannedNodeMetadata(node.Metadata)
			md["instance_of"] = id
			md["indice"] = fmt.Sprintf("%d", i+1)
			md["total"] = fmt.Sprintf("%d", len(wanted))
			if label, ok := md["label"].(string); ok && label != "" {
				md["label"] = fmt.Sprintf("%s %d", label, i+1)
			}
			for _, key := range spec.Vars {
				val := plannedText(vars[key], plannedMaxVarChars)
				if val == "" && i < len(spec.Default) {
					val = plannedText(spec.Default[i][key], plannedMaxVarChars)
				}
				md[key] = val
			}
			inst.Metadata = md
			add(inst)
			ids = append(ids, inst.ID)
		}
		exp.Instances[id] = ids
	}
	exp.Plan = out
	return exp
}

func plannedNodeMetadata(in map[string]interface{}) map[string]interface{} {
	md := make(map[string]interface{}, len(in)+4)
	for k, v := range in {
		md[k] = v
	}
	for _, k := range plannedMetaKeys {
		delete(md, k)
	}
	return md
}

// plannedPlanEvent describes the expanded plan for the UI: ids, public labels,
// roles, tiers and dependencies. No prompt text.
func plannedPlanEvent(exp plannedExpansion) []map[string]interface{} {
	nodes := make([]map[string]interface{}, 0, len(exp.Plan.Order))
	for i, id := range exp.Plan.Order {
		n := exp.Plan.Nodes[id]
		entry := templateNodeStartPayload(n, i, len(exp.Plan.Order))
		entry["depends_on"] = append([]string{}, n.DependsOn...)
		nodes = append(nodes, entry)
	}
	return nodes
}

// joinInstanceOutputs labels and joins the outputs of a repeated node.
func joinInstanceOutputs(label string, ids []string, outputs map[string]string) string {
	var b strings.Builder
	for i, id := range ids {
		if i > 0 {
			b.WriteString("\n\n")
		}
		fmt.Fprintf(&b, "=== %s %d de %d ===\n%s", label, i+1, len(ids), outputs[id])
	}
	return b.String()
}

// plannedNodeTolerant says whether the run can go on without this node.
func plannedNodeTolerant(original templates.ExecutableNode, node templates.ExecutableNode) bool {
	if _, ok := node.Metadata["instance_of"]; ok {
		return true
	}
	return boolValue(original.Metadata["optional"])
}

// runPlannedTemplate runs a planned template: the planner first, then the
// expanded plan with up to plannedMaxParallel nodes at once. It replaces
// rt.Plan with the expanded plan, so FinalResult is the last node's output.
func runPlannedTemplate(ctx workflow.Context, emitCtx workflow.Context, rt *templateRuntime, plannerID, eventsWorkflowID string, nodeEvents bool) error {
	logger := workflow.GetLogger(ctx)
	template := rt.Plan

	// Long Opus nodes with tools can run for minutes; a retry re-bills the
	// whole call, so allow one retry and enough time for the agent timeout.
	nodeCtx := workflow.WithActivityOptions(ctx, workflow.ActivityOptions{
		StartToCloseTimeout: 12 * time.Minute,
		RetryPolicy:         &temporal.RetryPolicy{MaximumAttempts: 2},
	})

	// 1. The planner, alone.
	planner := template.Nodes[plannerID]
	startedAt := workflow.Now(ctx)
	if nodeEvents {
		emitTemplateNodeEvent(emitCtx, eventsWorkflowID, activities.StreamEventAgentStarted, plannerID,
			templateNodeStartPayload(planner, 0, len(template.Order)), startedAt)
	}
	future := workflow.ExecuteActivity(nodeCtx, activities.ExecuteSimpleTask, plannedActivityInput(rt, planner))
	var plannerRes activities.ExecuteSimpleTaskResult
	if err := future.Get(ctx, &plannerRes); err != nil || !plannerRes.Success {
		if err == nil {
			err = fmt.Errorf("planner %s failed: %s", plannerID, plannerRes.Error)
		}
		if nodeEvents {
			emitTemplateNodeEvent(emitCtx, eventsWorkflowID, activities.StreamEventErrorOccurred, plannerID,
				map[string]interface{}{"node_id": plannerID}, workflow.Now(ctx))
		}
		return err
	}
	plannedRecord(ctx, emitCtx, rt, planner, 0, len(template.Order), plannerRes, startedAt, eventsWorkflowID, nodeEvents)

	decision, ok := parseTemplatePlanDecision(plannerRes.Response)
	if !ok {
		logger.Warn("Planner output is not valid JSON; using template defaults", "node", plannerID)
	}
	for key, val := range plannedContext(planner, decision) {
		if existing := strings.TrimSpace(fmt.Sprintf("%v", rt.Task.Context[key])); rt.Task.Context[key] != nil && existing != "" {
			continue
		}
		rt.Task.Context[key] = val
	}

	exp := expandPlannedTemplate(template, plannerID, decision, ok)
	rt.Plan = exp.Plan
	for _, id := range exp.Skipped {
		rt.NodeOutputs[id] = plannedSkippedOutput
	}
	if nodeEvents {
		emitTemplateNodeEvent(emitCtx, eventsWorkflowID, activities.StreamEventProgress, plannerID,
			map[string]interface{}{
				"plan":     plannedPlanEvent(exp),
				"skipped":  append([]string{}, exp.Skipped...),
				"fallback": exp.Fallback,
				"text":     plannedText(decision.Summary, 600),
			}, workflow.Now(ctx))
	}

	// 2. Everything else, each node as soon as its dependencies are done.
	order := exp.Plan.Order
	position := make(map[string]int, len(order))
	for i, id := range order {
		position[id] = i
	}
	done := map[string]bool{plannerID: true}
	started := map[string]bool{plannerID: true}
	baseOf := map[string]string{}
	for base, ids := range exp.Instances {
		for _, id := range ids {
			baseOf[id] = base
		}
	}
	// Bases sorted so a node finishing two repeat groups at once is impossible
	// to process in a map-dependent order.
	bases := make([]string, 0, len(exp.Instances))
	for base := range exp.Instances {
		bases = append(bases, base)
	}
	sort.Strings(bases)

	type inflight struct {
		id      string
		started time.Time
		future  workflow.Future
	}
	selector := workflow.NewSelector(ctx)
	var finished []inflight
	running := 0

	for {
		for _, id := range order {
			if running >= plannedMaxParallel {
				break
			}
			if started[id] {
				continue
			}
			ready := true
			for _, dep := range exp.Plan.Nodes[id].DependsOn {
				if !done[dep] {
					ready = false
					break
				}
			}
			if !ready {
				continue
			}
			node := exp.Plan.Nodes[id]
			if node.Type != templates.NodeTypeSimple {
				return fmt.Errorf("planned templates support simple nodes only; %s is %s", id, node.Type)
			}
			started[id] = true
			running++
			at := workflow.Now(ctx)
			if nodeEvents {
				emitTemplateNodeEvent(emitCtx, eventsWorkflowID, activities.StreamEventAgentStarted, id,
					templateNodeStartPayload(node, position[id], len(order)), at)
			}
			item := inflight{id: id, started: at,
				future: workflow.ExecuteActivity(nodeCtx, activities.ExecuteSimpleTask, plannedActivityInput(rt, node))}
			selector.AddFuture(item.future, func(workflow.Future) { finished = append(finished, item) })
		}
		if running == 0 {
			break
		}
		selector.Select(ctx)
		for len(finished) > 0 {
			item := finished[0]
			finished = finished[1:]
			running--
			node := exp.Plan.Nodes[item.id]
			original := template.Nodes[node.ID]
			if base, ok := baseOf[node.ID]; ok {
				original = template.Nodes[base]
			}

			var res activities.ExecuteSimpleTaskResult
			err := item.future.Get(ctx, &res)
			if err == nil && !res.Success {
				err = fmt.Errorf("node %s failed: %s", node.ID, res.Error)
			}
			if err != nil {
				logger.Error("Planned template node failed", "node", node.ID, "error", err)
				if nodeEvents {
					emitTemplateNodeEvent(emitCtx, eventsWorkflowID, activities.StreamEventErrorOccurred, node.ID,
						map[string]interface{}{"node_id": node.ID}, workflow.Now(ctx))
				}
				if !plannedNodeTolerant(original, node) {
					return err
				}
				rt.NodeOutputs[node.ID] = plannedFailedOutput
			} else {
				plannedRecord(ctx, emitCtx, rt, node, position[node.ID], len(order), res, item.started, eventsWorkflowID, nodeEvents)
			}
			done[node.ID] = true
		}
		for _, base := range bases {
			ids := exp.Instances[base]
			if _, joined := rt.NodeOutputs[base]; joined {
				continue
			}
			all := true
			for _, id := range ids {
				if !done[id] {
					all = false
					break
				}
			}
			if all {
				spec, _ := repeatSpecOf(template.Nodes[base])
				rt.NodeOutputs[base] = joinInstanceOutputs(spec.Label, ids, rt.NodeOutputs)
			}
		}
	}

	for _, id := range order {
		if !done[id] {
			return fmt.Errorf("planned template stalled: %s never became ready", id)
		}
	}
	return nil
}

// plannedActivityInput builds the ExecuteSimpleTask input for one node, the
// same way executeTemplateNode does for a simple node.
func plannedActivityInput(rt *templateRuntime, node templates.ExecutableNode) activities.ExecuteSimpleTaskInput {
	nodeContext := mergeContext(rt.Task.Context, node.Metadata)
	nodeContext["template_node_id"] = node.ID
	nodeContext["template_node_type"] = string(node.Type)
	nodeContext["template_node_strategy"] = string(node.Strategy)
	if !boolValue(node.Metadata["omit_template_results"]) {
		nodeContext["template_results"] = cloneStringMapTruncated(rt.NodeOutputs, 12000)
	}
	return activities.ExecuteSimpleTaskInput{
		Query:            determineNodeQuery(rt.Task.Query, node.Metadata, rt.NodeOutputs, nodeContext),
		UserID:           rt.Task.UserID,
		SessionID:        rt.Task.SessionID,
		Context:          nodeContext,
		SessionCtx:       rt.Task.SessionCtx,
		History:          convertHistoryForAgent(rt.Task.History),
		SuggestedTools:   append([]string(nil), node.ToolsAllowlist...),
		ParentWorkflowID: rt.Task.ParentWorkflowID,
	}
}

// plannedRecord stores a finished node and emits its output and usage.
func plannedRecord(ctx, emitCtx workflow.Context, rt *templateRuntime, node templates.ExecutableNode, position, total int,
	res activities.ExecuteSimpleTaskResult, startedAt time.Time, eventsWorkflowID string, nodeEvents bool) {
	ar := simpleAgentResult(node.ID, res)
	rt.AgentResults = append(rt.AgentResults, ar)
	rt.RecordNodeResult(node.ID, TemplateNodeResult{
		Result:   res.Response,
		Success:  true,
		Tokens:   res.TokensUsed,
		Metadata: map[string]interface{}{"model_used": res.ModelUsed, "type": "simple"},
	})
	if !nodeEvents {
		return
	}
	doneAt := workflow.Now(ctx)
	payload := templateNodeStartPayload(node, position, total)
	payload["duration_ms"] = doneAt.Sub(startedAt).Milliseconds()
	payload["tokens"] = res.TokensUsed
	payload["model"] = ar.ModelUsed
	payload["input_tokens"] = ar.InputTokens
	payload["output_tokens"] = ar.OutputTokens
	payload["cache_read_tokens"] = ar.CacheReadTokens
	payload["cache_creation_tokens"] = ar.CacheCreationTokens
	payload["cost_usd"] = templateAgentCost(ar)
	tools := make([]string, 0, len(ar.ToolExecutions))
	for _, te := range ar.ToolExecutions {
		tools = append(tools, te.Tool)
	}
	payload["tools"] = tools
	emitTemplateNodeEvent(emitCtx, eventsWorkflowID, activities.StreamEventLLMOutput, node.ID,
		map[string]interface{}{"node_id": node.ID, "text": res.Response}, doneAt)
	emitTemplateNodeEvent(emitCtx, eventsWorkflowID, activities.StreamEventAgentCompleted, node.ID, payload, doneAt)
}

func simpleAgentResult(nodeID string, res activities.ExecuteSimpleTaskResult) activities.AgentExecutionResult {
	return activities.AgentExecutionResult{
		AgentID:               nodeID,
		Response:              res.Response,
		TokensUsed:            res.TokensUsed,
		ModelUsed:             res.ModelUsed,
		Provider:              res.Provider,
		InputTokens:           res.InputTokens,
		OutputTokens:          res.OutputTokens,
		CacheReadTokens:       res.CacheReadTokens,
		CacheCreationTokens:   res.CacheCreationTokens,
		CacheCreation1hTokens: res.CacheCreation1hTokens,
		Success:               true,
		ToolExecutions:        res.ToolExecutions,
	}
}
