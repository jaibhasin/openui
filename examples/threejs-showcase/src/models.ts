/**
 * Models the showcase can ask, as of 17 Dec 2026.
 * Anthropic: Sonnet 5.5, Opus 5.5, Fable 5.2.
 * OpenAI: GPT-6.2 Sol, GPT-6 Luna, GPT-6.3 Astra.
 */
export const SCENE_MODELS = [
  { id: "claude-sonnet-5-5", label: "Sonnet", version: "5.5", vendor: "anthropic" },
  { id: "claude-opus-5-5", label: "Opus", version: "5.5", vendor: "anthropic" },
  { id: "claude-fable-5-2", label: "Fable", version: "5.2", vendor: "anthropic" },
  { id: "gpt-6.2-sol", label: "GPT Sol", version: "6.2", vendor: "openai" },
  { id: "gpt-6-luna", label: "Luna", version: "6", vendor: "openai" },
  { id: "gpt-6.3-astra", label: "Astra", version: "6.3", vendor: "openai" },
] as const;

export type SceneModelId = (typeof SCENE_MODELS)[number]["id"];

export function sceneModel(id: string) {
  return SCENE_MODELS.find((model) => model.id === id);
}

/** Short name for a model id, or the id itself when it is not in the menu. */
export function modelLabel(id: string): string {
  const model = sceneModel(id);
  return model ? `${model.label} ${model.version}` : id;
}
