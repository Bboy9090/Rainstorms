import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

/** Uniform Type Identifiers, which iOS uses to pick the right share targets. */
const UTI: Record<string, string> = {
  md: "net.daringfireball.markdown",
  docx: "org.openxmlformats.wordprocessingml.document",
  pdf: "com.adobe.pdf",
};

export type ShareOutcome = "shared" | "unavailable";

/**
 * Write an exported file to the app's cache and open the system share sheet.
 * Returns "unavailable" when the device cannot share, so the caller can say so
 * instead of failing silently.
 */
export async function shareExport(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
  format: string,
): Promise<ShareOutcome> {
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(bytes);
  if (!(await Sharing.isAvailableAsync())) {
    return "unavailable";
  }
  await Sharing.shareAsync(file.uri, {
    mimeType,
    UTI: UTI[format],
    dialogTitle: fileName,
  });
  return "shared";
}
