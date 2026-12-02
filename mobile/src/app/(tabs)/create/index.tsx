import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useRef, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button, Icon } from "@/components/ui";
import { duration } from "@/lib/format";
import { colors, radius } from "@/lib/theme";
import { createFromUrl, uploadAndCreate, type CreateOptions } from "@/lib/upload";

const LENGTHS: { key: NonNullable<CreateOptions["clip_length_pref"]>; label: string }[] = [
  { key: "ai_optimized", label: "Auto" },
  { key: "15-30", label: "15–30s" },
  { key: "31-45", label: "30–45s" },
  { key: "60+", label: "60s+" },
];

const STYLES = ["funny", "hype", "inspiring", "informative", "dramatic", "wholesome", "sad", "controversial"];

export default function Create() {
  const [url, setUrl] = useState("");
  const [video, setVideo] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"clips" | "transcript">("clips");
  const [length, setLength] = useState<NonNullable<CreateOptions["clip_length_pref"]>>("ai_optimized");
  const [styles_, setStyles] = useState<string[]>([]);
  const [rights, setRights] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const hasSource = !!video || /^https?:\/\/\S+\.\S+/.test(url.trim());

  async function pickVideo() {
    // iOS 14+ uses the system photo picker, which needs no library permission.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      // Upload the original file; transcoding a long video on the phone is slow.
      preferredAssetRepresentationMode:
        ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      quality: 1,
    });
    if (result.canceled || !result.assets[0]) return;
    setVideo(result.assets[0]);
    setUrl("");
  }

  function toggleStyle(s: string) {
    Haptics.selectionAsync().catch(() => {});
    setStyles((cur) =>
      cur.includes(s) ? cur.filter((x) => x !== s) : cur.length >= 4 ? cur : [...cur, s]
    );
  }

  async function submit() {
    if (!rights) return;
    const options: CreateOptions = {
      rights_confirmed: true,
      title,
      mode,
      clip_length_pref: length,
      style_prefs: styles_,
    };
    setSubmitting(true);
    try {
      let projectId: string;
      if (video) {
        abortRef.current = new AbortController();
        setProgress(0);
        ({ projectId } = await uploadAndCreate(video, options, setProgress, abortRef.current.signal));
      } else {
        ({ projectId } = await createFromUrl(url, options));
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setVideo(null);
      setUrl("");
      setTitle("");
      setRights(false);
      router.push(`/project/${projectId}`);
    } catch (e) {
      if (abortRef.current?.signal.aborted) return;
      Alert.alert("Couldn't start the project", e instanceof Error ? e.message : "Try again.");
    } finally {
      abortRef.current = null;
      setProgress(null);
      setSubmitting(false);
    }
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      contentContainerStyle={s.scroll}
    >
      {/* Source */}
      {video ? (
        <View style={s.picked}>
          <View style={s.pickedThumb}>
            <Image source={video.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.pickedName} numberOfLines={2}>
              {video.fileName ?? "Video from Photos"}
            </Text>
            <Text style={s.muted}>
              {[duration((video.duration ?? 0) / 1000), video.fileSize ? `${(video.fileSize / 1024 / 1024).toFixed(0)} MB` : null]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
          {!submitting && (
            <Pressable hitSlop={12} onPress={() => setVideo(null)} accessibilityLabel="Remove video">
              <Icon name="xmark.circle.fill" size={22} color={colors.faint} />
            </Pressable>
          )}
        </View>
      ) : (
        <>
          <View style={s.urlBox}>
            <Icon name="link" size={18} color={colors.muted} />
            <TextInput
              style={s.urlInput}
              placeholder="Paste a YouTube or video link"
              placeholderTextColor={colors.faint}
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              textContentType="URL"
              returnKeyType="done"
            />
          </View>
          <Text style={s.or}>or</Text>
          <Pressable style={({ pressed }) => [s.pickCard, pressed && { opacity: 0.8 }]} onPress={pickVideo}>
            <View style={s.pickIcon}>
              <Icon name="photo.on.rectangle.angled" size={24} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.pickTitle}>Choose from Photos</Text>
              <Text style={s.muted}>Up to 1 GB</Text>
            </View>
            <Icon name="chevron.right" size={14} color={colors.faint} />
          </Pressable>
        </>
      )}

      {/* Options */}
      <Text style={s.label}>Title</Text>
      <TextInput
        style={s.field}
        placeholder="Optional"
        placeholderTextColor={colors.faint}
        value={title}
        onChangeText={setTitle}
        maxLength={200}
      />

      <Text style={s.label}>What do you want?</Text>
      <View style={s.segment}>
        {(["clips", "transcript"] as const).map((m) => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            style={[s.segmentItem, mode === m && s.segmentActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === m }}
          >
            <Text style={[s.segmentText, mode === m && { color: colors.text }]}>
              {m === "clips" ? "Viral clips" : "Transcript only"}
            </Text>
          </Pressable>
        ))}
      </View>

      {mode === "clips" && (
        <>
          <Text style={s.label}>Clip length</Text>
          <View style={s.chips}>
            {LENGTHS.map((l) => (
              <Chip key={l.key} label={l.label} active={length === l.key} onPress={() => setLength(l.key)} />
            ))}
          </View>

          <Text style={s.label}>Moments to look for <Text style={s.muted}>(up to 4)</Text></Text>
          <View style={s.chips}>
            {STYLES.map((st) => (
              <Chip
                key={st}
                label={st[0].toUpperCase() + st.slice(1)}
                active={styles_.includes(st)}
                onPress={() => toggleStyle(st)}
              />
            ))}
          </View>
        </>
      )}

      <Pressable style={s.rights} onPress={() => setRights((r) => !r)}>
        <Text style={s.rightsText}>I own this video or have permission to use it</Text>
        <Switch value={rights} onValueChange={setRights} trackColor={{ true: colors.brand }} />
      </Pressable>

      {progress != null ? (
        <View style={{ gap: 10 }}>
          <View style={s.track}>
            <View style={[s.bar, { width: `${Math.round(progress * 100)}%` }]} />
          </View>
          <Text style={[s.muted, { textAlign: "center" }]}>
            {progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : "Starting your project…"}
          </Text>
          {progress < 1 && (
            <Button title="Cancel upload" variant="ghost" onPress={() => abortRef.current?.abort()} />
          )}
        </View>
      ) : (
        <Button
          title={mode === "clips" ? "Find clips" : "Transcribe"}
          icon="sparkles"
          loading={submitting}
          disabled={!hasSource || !rights}
          onPress={submit}
        />
      )}
      <Text style={s.footnote}>Each project uses credits from your plan.</Text>
    </ScrollView>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[s.chip, active && s.chipActive]}
    >
      <Text style={[s.chipText, active && { color: colors.brand }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 48, gap: 12 },
  muted: { color: colors.muted, fontSize: 13 },
  urlBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 56,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  urlInput: { flex: 1, color: colors.text, fontSize: 17, height: "100%" },
  or: { color: colors.faint, textAlign: "center", fontSize: 13 },
  pickCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  pickIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  pickTitle: { color: colors.text, fontSize: 17, fontWeight: "600", marginBottom: 2 },
  picked: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  pickedThumb: { width: 56, height: 72, borderRadius: 10, overflow: "hidden", backgroundColor: colors.surfaceHigh },
  pickedName: { color: colors.text, fontSize: 15, fontWeight: "600" },
  label: { color: colors.text, fontSize: 15, fontWeight: "600", marginTop: 14 },
  field: {
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 16,
  },
  segment: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.md, padding: 3 },
  segmentItem: { flex: 1, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  segmentActive: { backgroundColor: colors.surfaceHigh },
  segmentText: { color: colors.muted, fontSize: 14, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surface,
    justifyContent: "center",
  },
  chipActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  chipText: { color: colors.text, fontSize: 14, fontWeight: "500" },
  rights: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 18,
    marginBottom: 6,
  },
  rightsText: { color: colors.text, fontSize: 15, flex: 1 },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceHigh, overflow: "hidden" },
  bar: { height: "100%", backgroundColor: colors.brand },
  footnote: { color: colors.faint, fontSize: 12, textAlign: "center" },
});
