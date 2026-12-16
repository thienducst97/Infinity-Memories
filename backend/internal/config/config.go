package config

import (
	"bufio"
	"os"
	"path/filepath"
	"strings"
)

type Config struct {
	Addr             string
	DBPath           string
	JWTSecret        string
	CORSOrigins      []string
	AdminEmail       string
	AdminPassword    string
	AnthropicAPIKey  string
	ClaudeModel      string
	ClaudeFastModel  string
	ClaudeEffort     string
	VoyageAPIKey     string
	VoyageModel      string
	ElevenLabsAPIKey string
	ElevenLabsVoice  string
	CKBRPC           string
	CKBExplorerTx    string
	TreasuryAddress  string
	AnchorKeyFile    string
}

// LoadDotEnv reads a .env file if present without overriding already set environment variables.
// It returns the absolute path of the first file it loaded ("" if none).
func LoadDotEnv(paths ...string) string {
	loaded := ""
	for _, p := range paths {
		f, err := os.Open(p)
		if err != nil {
			continue
		}
		if loaded == "" {
			if abs, err := filepath.Abs(p); err == nil {
				loaded = abs
			}
		}
		sc := bufio.NewScanner(f)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			k, v, ok := strings.Cut(line, "=")
			if !ok {
				continue
			}
			k = strings.TrimSpace(k)
			v = strings.Trim(strings.TrimSpace(v), `"'`)
			if k != "" && os.Getenv(k) == "" {
				_ = os.Setenv(k, v)
			}
		}
		_ = f.Close()
	}
	return loaded
}

// resolvePath anchors a relative path to baseDir so the database and key files
// do not depend on the process working directory (running from backend/ vs the
// repo root would otherwise open a different, empty database).
func resolvePath(p, baseDir string) string {
	if p == "" || p == ":memory:" || filepath.IsAbs(p) || baseDir == "" {
		return p
	}
	return filepath.Join(baseDir, p)
}

func env(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func splitCSV(v string) []string {
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func Load(envFiles ...string) Config {
	var loaded string
	if len(envFiles) > 0 {
		loaded = LoadDotEnv(envFiles...)
	} else {
		loaded = LoadDotEnv(".env", "../.env")
	}
	baseDir := ""
	if loaded != "" {
		baseDir = filepath.Dir(loaded)
	}
	cfg := Config{
		Addr:             env("IM_ADDR", ":8080"),
		DBPath:           env("IM_DB_PATH", "data/infinity_memories.db"),
		JWTSecret:        env("IM_JWT_SECRET", "im-dev-secret-change-in-production-9f8a7b6c"),
		CORSOrigins:      splitCSV(env("IM_CORS_ORIGINS", "http://localhost:5173,http://localhost:8080")),
		AdminEmail:       env("IM_ADMIN_EMAIL", "admin@infinitymemories.ai"),
		AdminPassword:    env("IM_ADMIN_PASSWORD", "Admin@Infinity2026!"),
		AnthropicAPIKey:  env("ANTHROPIC_API_KEY", ""),
		ClaudeModel:      env("IM_CLAUDE_DEFAULT_MODEL", "claude-opus-5-5"),
		ClaudeFastModel:  env("IM_CLAUDE_FAST_MODEL", "claude-haiku-5-5"),
		ClaudeEffort:     env("IM_CLAUDE_EFFORT", "medium"),
		VoyageAPIKey:     env("VOYAGE_API_KEY", ""),
		VoyageModel:      env("IM_VOYAGE_MODEL", "voyage-multilingual-2"),
		ElevenLabsAPIKey: env("ELEVENLABS_API_KEY", ""),
		ElevenLabsVoice:  env("IM_ELEVENLABS_DEFAULT_VOICE", "21m00Tcm4TlvDq8ikWAM"),
		CKBRPC:           env("IM_CKB_RPC", "https://testnet.ckbapp.dev/"),
		CKBExplorerTx:    env("IM_CKB_EXPLORER_TX", "https://testnet.explorer.nervos.org/transaction/"),
		TreasuryAddress:  env("IM_CKB_TREASURY_ADDRESS", ""),
		AnchorKeyFile:    env("IM_CKB_ANCHOR_KEY_FILE", "data/anchor.key"),
	}
	cfg.DBPath = resolvePath(cfg.DBPath, baseDir)
	cfg.AnchorKeyFile = resolvePath(cfg.AnchorKeyFile, baseDir)
	return cfg
}
