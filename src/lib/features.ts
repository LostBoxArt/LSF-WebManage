export const coreFeatures = {
  gpfs: false,
  gpu: false,
  hardware: false,
  hardwareRefresh: false,
  inventory: false,
  grafana: false,
  tower: false,
  power: false
};

export type Features = typeof coreFeatures;

export async function loadFeatures(signal: AbortSignal): Promise<Features> {
  const response = await fetch('/api/features', { signal });
  if (!response.ok) throw new Error('Feature settings unavailable');
  const settings = await response.json();
  const features = { ...coreFeatures };
  for (const key of Object.keys(features) as (keyof Features)[]) {
    features[key] = settings[key] === true;
  }
  return features;
}
