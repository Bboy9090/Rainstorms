import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, spacing, borderRadius } from "../src/utils/theme";
import { analyzeManuscript, LONG_SENTENCE_WORDS } from "../src/studio/analyzer";
import {
  EXPORT_FORMATS,
  ExportFormat,
  manuscriptTitle,
  safeFileName,
} from "../src/studio/exporters";
import { SAMPLE_MANUSCRIPT } from "../src/studio/sampleManuscript";
import { loadManuscript, saveManuscript } from "../src/studio/storage";
import { shareExport } from "../src/studio/nativeShare";

type SaveState = "loading" | "saved" | "saving" | "error";

function downloadOnWeb(bytes: Uint8Array, mime: string, fileName: string) {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Stat({
  label,
  value,
  hint,
  testID,
}: {
  label: string;
  value: string;
  hint?: string;
  testID?: string;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue} testID={testID}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
    </View>
  );
}

export default function StudioScreen() {
  const router = useRouter();

  const [text, setText] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("loading");
  const [notice, setNotice] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    loadManuscript().then((saved) => {
      if (!alive) return;
      setText(saved);
      setSaveState("saved");
    });
    return () => {
      alive = false;
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  const onChange = (value: string) => {
    setText(value);
    setSaveState("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaveState((await saveManuscript(value)) ? "saved" : "error");
    }, 600);
  };

  const analysis = useMemo(() => analyzeManuscript(text), [text]);
  const title = useMemo(() => manuscriptTitle(text), [text]);
  const flagged = analysis.findings.filter((f) => f.passive || f.long);

  const exportAs = async (format: ExportFormat) => {
    const spec = EXPORT_FORMATS[format];
    const fileName = `${safeFileName(title)}.${format}`;
    try {
      if (Platform.OS === "web") {
        downloadOnWeb(spec.build(text), spec.mime, fileName);
        setNotice(`Downloaded ${fileName}`);
      } else {
        const outcome = await shareExport(
          spec.build(text),
          fileName,
          spec.mime,
          format,
        );
        setNotice(
          outcome === "shared"
            ? `Shared ${fileName}`
            : "Sharing is not available on this device.",
        );
      }
    } catch {
      setNotice(`Could not export ${spec.label}. Please try again.`);
    }
  };

  const resetToSample = () => {
    if (
      Platform.OS === "web" &&
      !window.confirm("Replace your manuscript with the sample story?")
    ) {
      return;
    }
    onChange(SAMPLE_MANUSCRIPT);
    setNotice("Sample manuscript restored.");
  };

  const saveLabel = {
    loading: "Opening…",
    saving: "Saving…",
    saved: "Saved on this device",
    error: "Not saved — storage unavailable",
  }[saveState];

  return (
    <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
      {/* Toolbar */}
      <View style={styles.toolbar}>
        <View style={styles.brand}>
          <Ionicons name="book" size={20} color={colors.primary} />
          <Text style={styles.brandText}>{"Bobby's Story Bench"}</Text>
          <Text
            style={[
              styles.saveState,
              saveState === "error" && { color: colors.error },
            ]}
            testID="save-state"
          >
            {saveLabel}
          </Text>
        </View>
        <View style={styles.toolbarActions}>
          {(Object.keys(EXPORT_FORMATS) as ExportFormat[]).map((format) => (
            <TouchableOpacity
              key={format}
              style={styles.exportButton}
              onPress={() => exportAs(format)}
              accessibilityRole="button"
              accessibilityLabel={`Export ${EXPORT_FORMATS[format].label}`}
              testID={`export-${format}`}
            >
              <Ionicons
                name="download-outline"
                size={14}
                color={colors.bgStart}
              />
              <Text style={styles.exportText}>
                {EXPORT_FORMATS[format].label}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={styles.ghostButton}
            onPress={resetToSample}
            accessibilityRole="button"
          >
            <Text style={styles.ghostText}>Sample</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.ghostButton}
            onPress={() => router.push("/home")}
            accessibilityRole="button"
            testID="open-home"
          >
            <Ionicons
              name="apps-outline"
              size={14}
              color={colors.textSecondary}
            />
            <Text style={styles.ghostText}>All tools</Text>
          </TouchableOpacity>
        </View>
      </View>
      {notice ? (
        <TouchableOpacity onPress={() => setNotice(null)} style={styles.notice}>
          <Text style={styles.noticeText} testID="studio-notice">
            {notice}
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Split screen */}
      <View style={styles.split}>
        <View style={[styles.pane, styles.editorPane]}>
          <Text style={styles.paneLabel}>MANUSCRIPT</Text>
          <TextInput
            style={styles.editor}
            value={text}
            onChangeText={onChange}
            multiline
            textAlignVertical="top"
            autoCorrect
            spellCheck
            placeholder="# Your title&#10;&#10;Start writing…"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Manuscript editor"
            testID="manuscript-editor"
          />
          <Text style={styles.editorHint}>
            # Title · ## Page or chapter · blank line between paragraphs
          </Text>
        </View>

        <ScrollView
          style={[styles.pane, styles.analysisPane]}
          contentContainerStyle={{ paddingBottom: spacing.lg }}
        >
          <Text style={styles.paneLabel}>ANALYSIS</Text>
          <View style={styles.stats}>
            <Stat
              label="Words"
              value={String(analysis.words)}
              testID="stat-words"
            />
            <Stat label="Sentences" value={String(analysis.sentences)} />
            <Stat
              label="Reading ease"
              value={String(analysis.readingEase)}
              hint="Flesch · higher is easier"
              testID="stat-ease"
            />
            <Stat
              label="Grade level"
              value={String(analysis.gradeLevel)}
              hint="Flesch–Kincaid"
              testID="stat-grade"
            />
            <Stat
              label="Passive voice"
              value={`${analysis.passiveCount} (${analysis.passivePercent}%)`}
              testID="stat-passive"
            />
            <Stat
              label="Long sentences"
              value={String(analysis.longSentenceCount)}
              hint={`over ${LONG_SENTENCE_WORDS} words`}
              testID="stat-long"
            />
          </View>
          <View style={styles.levelRow}>
            <Ionicons name="school-outline" size={16} color={colors.accent} />
            <Text style={styles.levelText} testID="reading-level">
              {analysis.readingLevel} · about {analysis.readingMinutes} min
              read-aloud
            </Text>
          </View>

          <Text style={styles.sectionTitle}>Sentences to review</Text>
          {flagged.length === 0 ? (
            <Text style={styles.clean} testID="no-findings">
              No passive or long sentences found. Nice and clear!
            </Text>
          ) : (
            flagged.map((f) => (
              <View key={f.index} style={styles.finding} testID="finding">
                <View style={styles.tags}>
                  {f.passive ? (
                    <Text style={[styles.tag, styles.tagPassive]}>
                      Passive: “{f.passive}”
                    </Text>
                  ) : null}
                  {f.long ? (
                    <Text style={[styles.tag, styles.tagLong]}>
                      Long: {f.words} words
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.findingText}>{f.text}</Text>
              </View>
            ))
          )}
          <Text style={styles.footnote}>
            Analysis runs on this device. Passive voice is detected
            heuristically; treat flags as suggestions.
          </Text>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgStart },
  toolbar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  brandText: { color: colors.textPrimary, fontSize: 18, fontWeight: "700" },
  saveState: { color: colors.textMuted, fontSize: 12 },
  toolbarActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  exportButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
  },
  exportText: { color: colors.bgStart, fontWeight: "700", fontSize: 13 },
  ghostButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
  },
  ghostText: { color: colors.textSecondary, fontSize: 13, fontWeight: "600" },
  notice: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.tintSuccess,
  },
  noticeText: { color: colors.textPrimary, fontSize: 13 },
  split: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    padding: spacing.md,
    gap: spacing.md,
  },
  pane: {
    flex: 1,
    backgroundColor: colors.cardBg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: borderRadius.sm,
    padding: spacing.md,
  },
  editorPane: { flexGrow: 3, flexBasis: 420, minWidth: 280, minHeight: 320 },
  analysisPane: { flexGrow: 2, flexBasis: 360, minWidth: 280, minHeight: 280 },
  paneLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
    marginBottom: spacing.sm,
  },
  editor: {
    flex: 1,
    color: colors.textPrimary,
    backgroundColor: colors.inputBg,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    padding: spacing.md,
    fontSize: 16,
    lineHeight: 26,
    fontFamily: Platform.select({ web: "Georgia, serif", default: undefined }),
  },
  editorHint: { color: colors.textMuted, fontSize: 11, marginTop: spacing.xs },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: {
    flexGrow: 1,
    flexBasis: 130,
    backgroundColor: colors.glassBg,
    borderRadius: borderRadius.sm,
    padding: spacing.sm + 2,
  },
  statValue: { color: colors.textPrimary, fontSize: 20, fontWeight: "700" },
  statLabel: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  statHint: { color: colors.textMuted, fontSize: 10, marginTop: 2 },
  levelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  levelText: { color: colors.accent, fontSize: 13, fontWeight: "600" },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "700",
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  clean: { color: colors.success, fontSize: 13 },
  finding: {
    borderLeftWidth: 3,
    borderLeftColor: colors.warning,
    paddingLeft: spacing.sm,
    marginBottom: spacing.sm,
  },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginBottom: 4 },
  tag: {
    fontSize: 11,
    fontWeight: "700",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  tagPassive: { backgroundColor: colors.tintAccent, color: colors.accent },
  tagLong: { backgroundColor: colors.tintSecondary, color: colors.secondary },
  findingText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  footnote: { color: colors.textMuted, fontSize: 11, marginTop: spacing.md },
});
