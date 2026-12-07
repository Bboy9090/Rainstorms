import AsyncStorage from "@react-native-async-storage/async-storage";
import { SAMPLE_MANUSCRIPT } from "./sampleManuscript";

/** The Studio manuscript lives on this device only; it is never uploaded. */
export const STUDIO_MANUSCRIPT_KEY = "storybench_studio_manuscript_v1";

export async function loadManuscript(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(STUDIO_MANUSCRIPT_KEY);
    return saved ?? SAMPLE_MANUSCRIPT;
  } catch {
    return SAMPLE_MANUSCRIPT;
  }
}

export async function saveManuscript(text: string): Promise<boolean> {
  try {
    await AsyncStorage.setItem(STUDIO_MANUSCRIPT_KEY, text);
    return true;
  } catch {
    return false;
  }
}
