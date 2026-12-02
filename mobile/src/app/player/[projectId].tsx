import { useEvent } from "expo";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { VideoView, useVideoPlayer } from "expo-video";
import * as Clipboard from "expo-clipboard";
import type { SFSymbol } from "expo-symbols";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/ui";
import { saveClipToPhotos, shareClip } from "@/lib/clipFile";
import { usePlayback } from "@/lib/playback";
import { colors } from "@/lib/theme";
import type { Clip, Project } from "@/lib/types";
import { useApi } from "@/lib/useApi";

/** Full-screen vertical pager over a project's finished clips, best first. */
export default function Player() {
  const { projectId, clip: startClipId } = useLocalSearchParams<{ projectId: string; clip?: string }>();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { data } = useApi<{ project: Project }>(`/api/projects/${projectId}`);

  const clips = useMemo(
    () =>
      ((data?.project.clips as Clip[]) ?? [])
        .filter((c) => c.status === "ready")
        .sort((a, b) => (b.virality_score ?? -1) - (a.virality_score ?? -1)),
    [data]
  );
  const startIndex = Math.max(0, clips.findIndex((c) => c.id === startClipId));
  const [active, setActive] = useState(startIndex);

  // Must keep the same identity for the FlatList's lifetime.
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setActive(first.index);
  }, []);

  if (!data) {
    return (
      <View style={[s.fill, { alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  return (
    <View style={s.fill}>
      <FlatList
        data={clips}
        keyExtractor={(c) => c.id}
        pagingEnabled
        showsVerticalScrollIndicator={false}
        initialScrollIndex={startIndex}
        getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        windowSize={3}
        renderItem={({ item, index }) => (
          <ClipPage
            clip={item}
            width={width}
            height={height}
            // Mount video only for the current page and its neighbours.
            mounted={Math.abs(index - active) <= 1}
            active={index === active}
          />
        )}
        ListEmptyComponent={
          <View style={{ height, alignItems: "center", justifyContent: "center" }}>
            <Text style={s.emptyText}>No finished clips yet.</Text>
          </View>
        }
      />
      <Pressable
        onPress={() => router.back()}
        hitSlop={14}
        accessibilityLabel="Close"
        style={[s.close, { top: insets.top + 8 }]}
      >
        <Icon name="xmark" size={20} color="#fff" />
      </Pressable>
    </View>
  );
}

function ClipPage({
  clip,
  width,
  height,
  mounted,
  active,
}: {
  clip: Clip;
  width: number;
  height: number;
  mounted: boolean;
  active: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { playback, error } = usePlayback(clip.id, mounted);
  const [busy, setBusy] = useState<null | "save" | "share">(null);

  const act = useCallback(
    async (kind: "save" | "share") => {
      setBusy(kind);
      try {
        if (kind === "save") {
          await saveClipToPhotos(clip.id);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          Alert.alert("Saved to Photos");
        } else {
          await shareClip(clip.id);
        }
      } catch (e) {
        Alert.alert(kind === "save" ? "Couldn't save" : "Couldn't share", e instanceof Error ? e.message : "Try again.");
      } finally {
        setBusy(null);
      }
    },
    [clip.id]
  );

  const caption = [clip.hook_text || clip.title, (clip.hashtags ?? []).map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")]
    .filter(Boolean)
    .join("\n\n");

  return (
    <View style={{ width, height, backgroundColor: "#000" }}>
      {mounted && playback ? (
        <ClipVideo uri={playback.video_url} active={active} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
          {error ? <Text style={s.emptyText}>{error}</Text> : <ActivityIndicator color="#fff" />}
        </View>
      )}

      {/* Right rail, TikTok/Shorts style */}
      <View style={[s.rail, { bottom: insets.bottom + 120 }]}>
        <RailButton icon="square.and.arrow.down" label="Save" loading={busy === "save"} onPress={() => act("save")} />
        <RailButton icon="square.and.arrow.up" label="Share" loading={busy === "share"} onPress={() => act("share")} />
        <RailButton
          icon="doc.on.doc"
          label="Caption"
          onPress={async () => {
            await Clipboard.setStringAsync(caption);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          }}
        />
      </View>

      {/* Bottom info */}
      <View style={[s.info, { paddingBottom: insets.bottom + 24 }]} pointerEvents="none">
        {clip.virality_score != null && (
          <View style={s.score}>
            <Icon name="flame.fill" size={13} color={colors.brand} />
            <Text style={s.scoreText}>{Math.round(clip.virality_score)} virality</Text>
          </View>
        )}
        <Text style={s.clipTitle} numberOfLines={2}>
          {clip.title || "Untitled clip"}
        </Text>
        {!!clip.hashtags?.length && (
          <Text style={s.tags} numberOfLines={1}>
            {clip.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}
          </Text>
        )}
      </View>
    </View>
  );
}

function ClipVideo({ uri, active }: { uri: string; active: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { status } = useEvent(player, "statusChange", { status: player.status });

  // Play the visible page from the start; pause the neighbours.
  useEffect(() => {
    if (active) {
      player.replay();
    } else {
      player.pause();
    }
  }, [active, player]);

  return (
    <Pressable style={StyleSheet.absoluteFill} onPress={() => (player.playing ? player.pause() : player.play())}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      {status === "loading" && (
        <View style={s.center} pointerEvents="none">
          <ActivityIndicator color="#fff" />
        </View>
      )}
      {active && !isPlaying && status === "readyToPlay" && (
        <View style={s.center} pointerEvents="none">
          <View style={s.playBadge}>
            <Icon name="play.fill" size={30} color="#fff" />
          </View>
        </View>
      )}
    </Pressable>
  );
}

function RailButton({
  icon,
  label,
  onPress,
  loading,
}: {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  loading?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={loading} accessibilityRole="button" accessibilityLabel={label} style={s.railButton}>
      <View style={s.railIcon}>
        {loading ? <ActivityIndicator color="#fff" /> : <Icon name={icon} size={22} color="#fff" />}
      </View>
      <Text style={s.railLabel}>{label}</Text>
    </Pressable>
  );
}

const shadow = { textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } };

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: "#000" },
  emptyText: { color: "#ccc", fontSize: 15, textAlign: "center", paddingHorizontal: 32 },
  close: {
    position: "absolute",
    left: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  playBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(0,0,0,0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  rail: { position: "absolute", right: 12, gap: 20, alignItems: "center" },
  railButton: { alignItems: "center", gap: 4 },
  railIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  railLabel: { color: "#fff", fontSize: 12, fontWeight: "600", ...shadow },
  info: { position: "absolute", left: 16, right: 84, bottom: 0, gap: 6 },
  score: { flexDirection: "row", alignItems: "center", gap: 4 },
  scoreText: { color: "#fff", fontSize: 13, fontWeight: "700", ...shadow },
  clipTitle: { color: "#fff", fontSize: 17, fontWeight: "700", lineHeight: 22, ...shadow },
  tags: { color: "rgba(255,255,255,0.85)", fontSize: 14, ...shadow },
});
