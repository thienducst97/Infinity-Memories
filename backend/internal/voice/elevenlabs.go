package voice

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"time"
)

const ElevenLabsBase = "https://api.elevenlabs.io/v1"

type VoiceInfo struct {
	VoiceID  string `json:"voice_id"`
	Name     string `json:"name"`
	Category string `json:"category"`
}

type Client struct {
	apiKey       string
	defaultVoice string
	http         *http.Client
}

func NewElevenLabs(apiKey, defaultVoice string) *Client {
	if strings.TrimSpace(defaultVoice) == "" {
		defaultVoice = "21m00Tcm4TlvDq8ikWAM"
	}
	return &Client{
		apiKey:       strings.TrimSpace(apiKey),
		defaultVoice: defaultVoice,
		http:         &http.Client{Timeout: 60 * time.Second},
	}
}

func (c *Client) Enabled() bool        { return c.apiKey != "" }
func (c *Client) DefaultVoice() string { return c.defaultVoice }

// Synthesize converts text into natural speech using ElevenLabs Multilingual v2 (supports Vietnamese & English).
func (c *Client) Synthesize(ctx context.Context, voiceID, text string) ([]byte, string, error) {
	if !c.Enabled() {
		return nil, "", fmt.Errorf("ELEVENLABS_API_KEY not configured")
	}
	if strings.TrimSpace(voiceID) == "" {
		voiceID = c.defaultVoice
	}
	payload := map[string]any{
		"text":     text,
		"model_id": "eleven_multilingual_v2",
		"voice_settings": map[string]any{
			"stability":         0.52,
			"similarity_boost":  0.78,
			"style":             0.25,
			"use_speaker_boost": true,
		},
	}
	body, _ := json.Marshal(payload)
	url := fmt.Sprintf("%s/text-to-speech/%s", ElevenLabsBase, voiceID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "audio/mpeg")
	req.Header.Set("xi-api-key", c.apiKey)

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, "", err
	}
	if resp.StatusCode >= 400 {
		return nil, "", fmt.Errorf("elevenlabs tts (%d): %s", resp.StatusCode, string(data))
	}
	ct := resp.Header.Get("Content-Type")
	if ct == "" {
		ct = "audio/mpeg"
	}
	return data, ct, nil
}

// ListVoices fetches available ElevenLabs voices (including cloned ones).
func (c *Client) ListVoices(ctx context.Context) ([]VoiceInfo, error) {
	if !c.Enabled() {
		return nil, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ElevenLabsBase+"/voices", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("xi-api-key", c.apiKey)
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("elevenlabs voices (%d): %s", resp.StatusCode, string(raw))
	}
	var out struct {
		Voices []VoiceInfo `json:"voices"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return out.Voices, nil
}

// CloneVoice creates an Instant Voice Clone on ElevenLabs from a user-uploaded voice sample.
func (c *Client) CloneVoice(ctx context.Context, name, description, fileName string, sample []byte) (string, error) {
	if !c.Enabled() {
		return "", fmt.Errorf("ELEVENLABS_API_KEY not configured")
	}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("name", name)
	if description != "" {
		_ = mw.WriteField("description", description)
	}
	fw, err := mw.CreateFormFile("files", fileName)
	if err != nil {
		return "", err
	}
	if _, err := fw.Write(sample); err != nil {
		return "", err
	}
	_ = mw.Close()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, ElevenLabsBase+"/voices/add", &buf)
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("xi-api-key", c.apiKey)

	resp, err := c.http.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("elevenlabs clone (%d): %s", resp.StatusCode, string(raw))
	}
	var out struct {
		VoiceID string `json:"voice_id"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", err
	}
	return out.VoiceID, nil
}
