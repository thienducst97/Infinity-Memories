package embedder

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const VoyageURL = "https://api.voyageai.com/v1/embeddings"

type Embedder interface {
	Enabled() bool
	Model() string
	Embed(ctx context.Context, texts []string, inputType string) ([][]float32, error)
}

type VoyageClient struct {
	apiKey string
	http   *http.Client

	mu    sync.RWMutex // model is changeable at runtime from the admin UI
	model string
}

func NewVoyage(apiKey, model string) *VoyageClient {
	if strings.TrimSpace(model) == "" {
		model = "voyage-multilingual-2"
	}
	return &VoyageClient{
		apiKey: strings.TrimSpace(apiKey),
		model:  model,
		http:   &http.Client{Timeout: 30 * time.Second},
	}
}

func (v *VoyageClient) Enabled() bool { return v.apiKey != "" }
func (v *VoyageClient) Model() string {
	v.mu.RLock()
	defer v.mu.RUnlock()
	return v.model
}

// SetModel switches the embedding model. Existing vectors keep their model tag;
// the memory engine re-embeds them in the background.
func (v *VoyageClient) SetModel(model string) {
	if m := strings.TrimSpace(model); m != "" {
		v.mu.Lock()
		v.model = m
		v.mu.Unlock()
	}
}

// Probe embeds a short text with the given model to confirm the model ID works.
func (v *VoyageClient) Probe(ctx context.Context, model string) error {
	if !v.Enabled() {
		return nil
	}
	vecs, err := v.embedWith(ctx, model, []string{"ping"}, "query")
	if err != nil {
		return err
	}
	if len(vecs) != 1 || len(vecs[0]) == 0 {
		return fmt.Errorf("voyage model %q returned no vector", model)
	}
	return nil
}

// Embed generates Voyage AI embeddings. inputType should be "document" when indexing memories or "query" when searching.
func (v *VoyageClient) Embed(ctx context.Context, texts []string, inputType string) ([][]float32, error) {
	return v.embedWith(ctx, v.Model(), texts, inputType)
}

func (v *VoyageClient) embedWith(ctx context.Context, model string, texts []string, inputType string) ([][]float32, error) {
	if !v.Enabled() || len(texts) == 0 {
		return nil, nil
	}
	payload := map[string]any{
		"model": model,
		"input": texts,
	}
	if inputType != "" {
		payload["input_type"] = inputType
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, VoyageURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+v.apiKey)

	resp, err := v.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("voyage api (%d): %s", resp.StatusCode, string(raw))
	}
	var out struct {
		Data []struct {
			Embedding []float32 `json:"embedding"`
			Index     int       `json:"index"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	vecs := make([][]float32, len(texts))
	for _, d := range out.Data {
		if d.Index >= 0 && d.Index < len(vecs) {
			vecs[d.Index] = d.Embedding
		}
	}
	return vecs, nil
}
