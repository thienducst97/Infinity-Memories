package claude

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const (
	BaseURL          = "https://api.anthropic.com/v1/messages"
	ModelsURL        = "https://api.anthropic.com/v1/models/"
	AnthropicVersion = "2023-06-01"

	// Server-side refusal fallback (beta). Only sent for models that support it.
	FallbackBeta = "server-side-fallback-2026-07-01"
)

// SupportsEffort reports whether the model accepts output_config.effort.
// Legacy models (Claude 3.x, Sonnet/Haiku 4.5 and earlier 4.x) reject it.
func SupportsEffort(model string) bool {
	m := strings.ToLower(model)
	for _, legacy := range []string{"claude-3", "-4-5", "-4-1", "-4-0", "claude-opus-4-2025", "claude-sonnet-4-2025"} {
		if strings.Contains(m, legacy) {
			return false
		}
	}
	return true
}

// SupportsServerFallback reports whether the model accepts `fallbacks: "default"`
// (Claude API). Haiku has no server-side fallback, so it is excluded.
func SupportsServerFallback(model string) bool {
	m := strings.ToLower(model)
	for _, p := range []string{"claude-opus-5", "claude-sonnet-5-5", "claude-fable-5"} {
		if strings.HasPrefix(m, p) {
			return true
		}
	}
	return false
}

type Client struct {
	apiKey string
	http   *http.Client

	mu           sync.RWMutex // models are changeable at runtime from the admin UI
	defaultModel string
	fastModel    string
	chatEffort   string
}

// WithChatEffort sets the effort level used for persona chat (low|medium|high|xhigh|max).
func (c *Client) WithChatEffort(effort string) *Client {
	c.SetChatEffort(effort)
	return c
}

func (c *Client) SetChatEffort(effort string) {
	c.mu.Lock()
	c.chatEffort = strings.ToLower(strings.TrimSpace(effort))
	c.mu.Unlock()
}

// SetModels swaps the platform default (chat) and fast (background) models.
// Empty values keep the current model.
func (c *Client) SetModels(defaultModel, fastModel string) {
	c.mu.Lock()
	if m := strings.TrimSpace(defaultModel); m != "" {
		c.defaultModel = m
	}
	if m := strings.TrimSpace(fastModel); m != "" {
		c.fastModel = m
	}
	c.mu.Unlock()
}

func (c *Client) ChatEffort() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.chatEffort
}

func New(apiKey, defaultModel, fastModel string) *Client {
	return &Client{
		apiKey:       strings.TrimSpace(apiKey),
		defaultModel: defaultModel,
		fastModel:    fastModel,
		http:         &http.Client{Timeout: 5 * time.Minute}, // thinking models can take longer per turn
	}
}

func (c *Client) Enabled() bool { return c.apiKey != "" }

func (c *Client) DefaultModel() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.defaultModel
}

func (c *Client) FastModel() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.fastModel
}

// CheckModel asks the Models API whether this API key can use the model ID,
// so a typo in the admin UI cannot break chat. Returns nil when no key is set.
func (c *Client) CheckModel(ctx context.Context, model string) error {
	if !c.Enabled() {
		return nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ModelsURL+url.PathEscape(model), nil)
	if err != nil {
		return err
	}
	req.Header.Set("x-api-key", c.apiKey)
	req.Header.Set("anthropic-version", AnthropicVersion)
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return fmt.Errorf("model %q does not exist or is not available to this API key", model)
	}
	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("claude models api (%d): %s", resp.StatusCode, string(raw))
	}
	return nil
}

type CacheControl struct {
	Type string `json:"type"` // "ephemeral"
}

type SystemBlock struct {
	Type         string        `json:"type"`
	Text         string        `json:"text"`
	CacheControl *CacheControl `json:"cache_control,omitempty"`
}

type Tool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"input_schema"`
}

type ContentBlock struct {
	Type      string          `json:"type"` // "text", "tool_use", "tool_result", "thinking", "redacted_thinking", ...
	Text      string          `json:"text,omitempty"`
	ID        string          `json:"id,omitempty"`
	Name      string          `json:"name,omitempty"`
	Input     json.RawMessage `json:"input,omitempty"`
	ToolUseID string          `json:"tool_use_id,omitempty"`
	Content   string          `json:"content,omitempty"`
	Thinking  string          `json:"thinking,omitempty"`
	Signature string          `json:"signature,omitempty"`
	Data      string          `json:"data,omitempty"`

	// raw keeps the block exactly as the API returned it (for block types this
	// client does not model) so it can be echoed back unchanged.
	raw json.RawMessage
}

// MarshalJSON echoes model-internal blocks back unchanged. Thinking blocks must
// be passed back with their (possibly empty) "thinking" text and signature.
func (b ContentBlock) MarshalJSON() ([]byte, error) {
	switch b.Type {
	case "thinking":
		return json.Marshal(map[string]string{"type": "thinking", "thinking": b.Thinking, "signature": b.Signature})
	case "redacted_thinking":
		return json.Marshal(map[string]string{"type": "redacted_thinking", "data": b.Data})
	case "text", "tool_use", "tool_result":
		type plain ContentBlock
		return json.Marshal(plain(b))
	default:
		if len(b.raw) > 0 {
			return b.raw, nil
		}
		type plain ContentBlock
		return json.Marshal(plain(b))
	}
}

func (b *ContentBlock) UnmarshalJSON(data []byte) error {
	type plain ContentBlock
	var p plain
	if err := json.Unmarshal(data, &p); err != nil {
		return err
	}
	*b = ContentBlock(p)
	b.raw = append(json.RawMessage(nil), data...)
	return nil
}

type MessageParam struct {
	Role    string `json:"role"`
	Content any    `json:"content"` // string or []ContentBlock
}

type OutputConfig struct {
	Effort string `json:"effort,omitempty"` // low | medium | high | xhigh | max
}

// Request is the Messages API body. Sampling params (temperature/top_p) are
// intentionally absent: current models reject them.
type Request struct {
	Model        string         `json:"model"`
	MaxTokens    int            `json:"max_tokens"`
	System       []SystemBlock  `json:"system,omitempty"`
	Tools        []Tool         `json:"tools,omitempty"`
	Messages     []MessageParam `json:"messages"`
	Stream       bool           `json:"stream,omitempty"`
	OutputConfig *OutputConfig  `json:"output_config,omitempty"`
	Fallbacks    any            `json:"fallbacks,omitempty"`

	// Effort is applied as output_config.effort only when the model supports it.
	Effort string `json:"-"`
}

// prepare fills model-dependent fields and returns extra beta headers.
func (c *Client) prepare(req *Request, defaultMax int) []string {
	if req.Model == "" {
		req.Model = c.DefaultModel()
	}
	if req.MaxTokens <= 0 {
		req.MaxTokens = defaultMax
	}
	if req.Effort != "" && SupportsEffort(req.Model) {
		req.OutputConfig = &OutputConfig{Effort: req.Effort}
	}
	var betas []string
	if SupportsServerFallback(req.Model) {
		req.Fallbacks = "default"
		betas = append(betas, FallbackBeta)
	}
	return betas
}

func (c *Client) newHTTPRequest(ctx context.Context, req Request, betas []string) (*http.Request, error) {
	body, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, BaseURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-api-key", c.apiKey)
	httpReq.Header.Set("anthropic-version", AnthropicVersion)
	if len(betas) > 0 {
		httpReq.Header.Set("anthropic-beta", strings.Join(betas, ","))
	}
	return httpReq, nil
}

type Usage struct {
	InputTokens              int `json:"input_tokens"`
	OutputTokens             int `json:"output_tokens"`
	CacheCreationInputTokens int `json:"cache_creation_input_tokens"`
	CacheReadInputTokens     int `json:"cache_read_input_tokens"`
}

type StopDetails struct {
	Type        string `json:"type"`
	Category    string `json:"category"`
	Explanation string `json:"explanation"`
}

type Response struct {
	ID          string         `json:"id"`
	Model       string         `json:"model"`
	Role        string         `json:"role"`
	Content     []ContentBlock `json:"content"`
	StopReason  string         `json:"stop_reason"`
	StopDetails *StopDetails   `json:"stop_details,omitempty"`
	Usage       Usage          `json:"usage"`
}

// Refused reports a safety-classifier or model refusal (HTTP 200, stop_reason "refusal").
func (r *Response) Refused() bool { return r.StopReason == "refusal" }

func (r *Response) Text() string {
	var sb strings.Builder
	for _, b := range r.Content {
		if b.Type == "text" {
			sb.WriteString(b.Text)
		}
	}
	return sb.String()
}

// lastFallback returns the index of the last server-side "fallback" boundary block, or -1.
func (r *Response) lastFallback() int {
	idx := -1
	for i, b := range r.Content {
		if b.Type == "fallback" {
			idx = i
		}
	}
	return idx
}

// EchoContent returns the assistant content to append to history. After a
// mid-output fallback, thinking and tool_use blocks before the boundary are
// omitted (the fallback block itself stays in place), as the API requires.
func (r *Response) EchoContent() []ContentBlock {
	fb := r.lastFallback()
	if fb < 0 {
		return r.Content
	}
	out := make([]ContentBlock, 0, len(r.Content))
	for i, b := range r.Content {
		if i < fb && (b.Type == "thinking" || b.Type == "redacted_thinking" || b.Type == "tool_use") {
			continue
		}
		out = append(out, b)
	}
	return out
}

// ToolUses returns tool calls to execute (only those after any fallback boundary).
func (r *Response) ToolUses() []ContentBlock {
	var out []ContentBlock
	for _, b := range r.Content[r.lastFallback()+1:] {
		if b.Type == "tool_use" {
			out = append(out, b)
		}
	}
	return out
}

func (c *Client) CreateMessage(ctx context.Context, req Request) (*Response, error) {
	if !c.Enabled() {
		return nil, fmt.Errorf("ANTHROPIC_API_KEY is not configured")
	}
	betas := c.prepare(&req, 4096)
	req.Stream = false

	httpReq, err := c.newHTTPRequest(ctx, req, betas)
	if err != nil {
		return nil, err
	}

	resp, err := c.http.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("claude api (%d): %s", resp.StatusCode, string(raw))
	}
	var out Response
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("decode claude response: %w", err)
	}
	return &out, nil
}

// StreamMessage streams Claude SSE events, invoking onDelta for each text chunk and returning the full assembled Response.
func (c *Client) StreamMessage(ctx context.Context, req Request, onDelta func(text string) error) (*Response, error) {
	if !c.Enabled() {
		return nil, fmt.Errorf("ANTHROPIC_API_KEY is not configured")
	}
	betas := c.prepare(&req, 8000)
	req.Stream = true

	httpReq, err := c.newHTTPRequest(ctx, req, betas)
	if err != nil {
		return nil, err
	}

	resp, err := c.http.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("claude stream (%d): %s", resp.StatusCode, string(raw))
	}

	result := &Response{Model: req.Model, Role: "assistant"}
	blockBuilders := map[int]*strings.Builder{}
	blockMeta := map[int]ContentBlock{}
	maxIdx := -1

	sc := bufio.NewScanner(resp.Body)
	sc.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)

	var eventType string
	for sc.Scan() {
		line := sc.Text()
		if strings.HasPrefix(line, "event: ") {
			eventType = strings.TrimSpace(strings.TrimPrefix(line, "event: "))
			continue
		}
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data: "))
		if data == "" || data == "[DONE]" {
			continue
		}

		switch eventType {
		case "message_start":
			var ev struct {
				Message struct {
					ID    string `json:"id"`
					Model string `json:"model"`
					Usage Usage  `json:"usage"`
				} `json:"message"`
			}
			if json.Unmarshal([]byte(data), &ev) == nil {
				result.ID = ev.Message.ID
				if ev.Message.Model != "" {
					result.Model = ev.Message.Model
				}
				result.Usage = ev.Message.Usage
			}
		case "content_block_start":
			var ev struct {
				Index        int          `json:"index"`
				ContentBlock ContentBlock `json:"content_block"`
			}
			if json.Unmarshal([]byte(data), &ev) == nil {
				blockMeta[ev.Index] = ev.ContentBlock
				blockBuilders[ev.Index] = &strings.Builder{}
				if ev.Index > maxIdx {
					maxIdx = ev.Index
				}
			}
		case "content_block_delta":
			var ev struct {
				Index int `json:"index"`
				Delta struct {
					Type        string `json:"type"`
					Text        string `json:"text"`
					PartialJSON string `json:"partial_json"`
					Thinking    string `json:"thinking"`
					Signature   string `json:"signature"`
				} `json:"delta"`
			}
			if json.Unmarshal([]byte(data), &ev) == nil {
				b := blockBuilders[ev.Index]
				if b == nil {
					b = &strings.Builder{}
					blockBuilders[ev.Index] = b
				}
				switch ev.Delta.Type {
				case "text_delta":
					b.WriteString(ev.Delta.Text)
					if onDelta != nil && ev.Delta.Text != "" {
						if err := onDelta(ev.Delta.Text); err != nil {
							return nil, err
						}
					}
				case "input_json_delta":
					b.WriteString(ev.Delta.PartialJSON)
				case "thinking_delta":
					b.WriteString(ev.Delta.Thinking)
				case "signature_delta":
					meta := blockMeta[ev.Index]
					meta.Signature += ev.Delta.Signature
					blockMeta[ev.Index] = meta
				}
			}
		case "message_delta":
			var ev struct {
				Delta struct {
					StopReason  string       `json:"stop_reason"`
					StopDetails *StopDetails `json:"stop_details"`
				} `json:"delta"`
				Usage struct {
					OutputTokens int `json:"output_tokens"`
				} `json:"usage"`
			}
			if json.Unmarshal([]byte(data), &ev) == nil {
				if ev.Delta.StopReason != "" {
					result.StopReason = ev.Delta.StopReason
				}
				if ev.Delta.StopDetails != nil {
					result.StopDetails = ev.Delta.StopDetails
				}
				if ev.Usage.OutputTokens > 0 {
					result.Usage.OutputTokens = ev.Usage.OutputTokens
				}
			}
		case "error":
			return nil, fmt.Errorf("claude stream error: %s", data)
		}
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}

	for i := 0; i <= maxIdx; i++ {
		blk := blockMeta[i]
		b := blockBuilders[i]
		if blk.Type == "text" && b != nil {
			blk.Text = b.String()
		} else if blk.Type == "thinking" && b != nil {
			blk.Thinking = b.String()
		} else if blk.Type == "tool_use" && b != nil {
			raw := strings.TrimSpace(b.String())
			if raw == "" {
				raw = "{}"
			}
			blk.Input = json.RawMessage(raw)
		}
		if blk.Type != "" {
			result.Content = append(result.Content, blk)
		}
	}
	return result, nil
}
