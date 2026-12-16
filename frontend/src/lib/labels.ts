export const MOOD_LABELS: Record<string, string> = {
  calm: "Calm",
  warm: "Warm",
  nostalgic: "Nostalgic",
  joyful: "Joyful",
  proud: "Proud",
  reflective: "Reflective",
  humorous: "Playful",
  bittersweet: "Bittersweet",
  amber: "Nostalgic",
  cyan: "Calm",
  violet: "Reflective",
  emerald: "Serene",
};

export const CATEGORY_LABELS: Record<string, string> = {
  childhood: "Childhood",
  family: "Family",
  love: "Love",
  career: "Career",
  wisdom: "Reflections",
  belief: "Beliefs",
  anecdote: "Memories",
  knowledge: "Wisdom",
};

export const SCOPE_LABELS: Record<string, string> = {
  public: "Public",
  friends: "Close Friends",
  family: "Family",
  private: "Private",
};

export const VISIBILITY_LABELS: Record<string, string> = {
  private: "Private",
  unlisted: "Anyone with link",
  public: "Public",
};

export const TIER_BADGE_LABELS: Record<string, string> = {
  free: "Starter",
  seeker: "Keeper",
  eternal: "Eternal",
};

export const TIER_DISPLAY_NAMES: Record<string, string> = {
  free: "Starter",
  seeker: "Memory Keeper",
  eternal: "Eternal",
};

export function friendlyTierName(id: string, fallback?: string): string {
  if (TIER_DISPLAY_NAMES[id]) return TIER_DISPLAY_NAMES[id];
  return fallback || id;
}

export function friendlyOrderStatus(status: string): string {
  switch (status) {
    case "confirmed":
      return "Confirmed";
    case "confirming":
      return "Confirming";
    case "pending":
      return "Awaiting payment";
    case "failed":
      return "Mismatch";
    case "expired":
      return "Expired";
    default:
      return status;
  }
}

export function friendlyModelQuality(model: string): string {
  if (model.toLowerCase().includes("opus")) return "Deepest expressive conversations";
  if (model.toLowerCase().includes("sonnet")) return "Deep, warm & emotionally rich conversations";
  return "Natural, fast everyday conversations";
}
