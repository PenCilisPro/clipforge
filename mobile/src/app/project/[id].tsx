import { router, Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { ClipTile } from "@/components/ClipTile";
import { isClipBusy, isProjectBusy, projectStatus } from "@/components/status";
import { Button, EmptyState, Icon, Pill } from "@/components/ui";
import { api } from "@/lib/api";
import { duration, timeAgo } from "@/lib/format";
import { colors, radius } from "@/lib/theme";
import type { Clip, JobType, Project } from "@/lib/types";
import { useApi } from "@/lib/useApi";

const STEPS: { type: JobType; label: string }[] = [
  { type: "download", label: "Get video" },
  { type: "transcribe", label: "Transcribe" },
  { type: "analyze", label: "Find moments" },
  { type: "render", label: "Render" },
];

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const [sharing, setSharing] = useState(false);
  const { data, error, loading, refreshing, refresh } = useApi<{ project: Project }>(
    `/api/projects/${id}`,
    {
      pollMs: 4000,
      shouldPoll: ({ project }) =>
        isProjectBusy(project) || ((project.clips as Clip[]) ?? []).some(isClipBusy),
    }
  );
  const project = data?.project;

  const clips = useMemo(
    () =>
      [...(((project?.clips as Clip[]) ?? []))].sort(
        (a, b) => (b.virality_score ?? -1) - (a.virality_score ?? -1)
      ),
    [project]
  );
  const playable = clips.filter((c) => c.status === "ready");

  if (loading && !project) {
    return <ActivityIndicator style={{ marginTop: 140 }} color={colors.muted} />;
  }
  if (!project) {
    return (
      <EmptyState
        icon="exclamationmark.triangle"
        title="Couldn't open this project"
        body={error ?? "It may have been deleted."}
        action={<Button title="Try again" variant="secondary" onPress={refresh} />}
      />
    );
  }

  const status = projectStatus(project);
  const busy = isProjectBusy(project);
  const tileWidth = (width - 16 * 2 - 12) / 2;

  async function shareTranscript() {
    setSharing(true);
    try {
      const text = await api<string>(`/api/projects/${id}/transcript?format=md`);
      await Share.share({ message: typeof text === "string" ? text : JSON.stringify(text), title: project?.title ?? "Transcript" });
    } catch (e) {
      Alert.alert("Couldn't get the transcript", e instanceof Error ? e.message : "Try again.");
    } finally {
      setSharing(false);
    }
  }

  function confirmDelete() {
    Alert.alert("Delete this project?", "Its clips are deleted too. This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await api(`/api/projects/${id}`, { method: "DELETE" });
            router.back();
          } catch (e) {
            Alert.alert("Couldn't delete", e instanceof Error ? e.message : "Try again.");
          }
        },
      },
    ]);
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={confirmDelete} hitSlop={10} style={s.headerAction} accessibilityRole="button" accessibilityLabel="Delete project">
              <Icon name="trash" size={18} color={colors.muted} />
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
      >
        <Text style={s.title}>{project.title || project.source_url || "Untitled video"}</Text>
        <View style={s.metaRow}>
          <Pill label={status.label} tone={status.tone} spinning={status.busy} />
          <Text style={s.meta}>
            {[duration(project.duration_seconds), timeAgo(project.created_at)].filter(Boolean).join(" · ")}
          </Text>
        </View>

        {busy && <Pipeline project={project} />}

        {project.status === "failed" && (
          <View style={s.errorBox}>
            <Icon name="exclamationmark.triangle.fill" size={16} color={colors.danger} />
            <Text style={s.errorText}>{project.error_message || "Something went wrong processing this video."}</Text>
          </View>
        )}

        {project.project_mode === "transcript" ? (
          project.status === "done" && (
            <Button title="Share transcript" icon="square.and.arrow.up" loading={sharing} onPress={shareTranscript} style={{ marginTop: 24 }} />
          )
        ) : clips.length > 0 ? (
          <>
            <View style={s.sectionRow}>
              <Text style={s.section}>Clips</Text>
              {playable.length > 0 && (
                <Text
                  style={s.playAll}
                  onPress={() => router.push({ pathname: "/player/[projectId]", params: { projectId: project.id } })}
                >
                  Play all
                </Text>
              )}
            </View>
            <View style={s.grid}>
              {clips.map((clip) => (
                <ClipTile
                  key={clip.id}
                  clip={clip}
                  width={tileWidth}
                  onPress={() =>
                    router.push({
                      pathname: "/player/[projectId]",
                      params: { projectId: project.id, clip: clip.id },
                    })
                  }
                />
              ))}
            </View>
          </>
        ) : (
          !busy && project.status === "done" && (
            <EmptyState
              icon="film"
              title="No clips found"
              body="The AI didn't find strong standalone moments in this video."
            />
          )
        )}
      </ScrollView>
    </>
  );
}

/** Download → Transcribe → Find moments → Render, driven by the job rows. */
function Pipeline({ project }: { project: Project }) {
  const jobs = project.jobs ?? [];
  const stateOf = (type: JobType) => {
    const js = jobs.filter((j) => j.job_type === type);
    if (js.some((j) => j.status === "active")) return "active";
    if (js.some((j) => j.status === "failed")) return "failed";
    if (js.length && js.every((j) => j.status === "completed")) return "done";
    return "todo";
  };
  const steps = STEPS.filter(
    (st) =>
      !(st.type === "download" && project.source_type === "upload") &&
      !(st.type === "render" && project.project_mode === "transcript")
  );
  return (
    <View style={s.pipeline}>
      {steps.map((st) => {
        const state = stateOf(st.type);
        return (
          <View key={st.type} style={s.step}>
            <View style={[s.dot, state === "done" && s.dotDone, state === "active" && s.dotActive]}>
              {state === "done" ? (
                <Icon name="checkmark" size={11} color="#fff" />
              ) : state === "active" ? (
                <ActivityIndicator size="small" color={colors.brand} style={{ transform: [{ scale: 0.6 }] }} />
              ) : null}
            </View>
            <Text style={[s.stepLabel, state !== "todo" && { color: colors.text }]}>{st.label}</Text>
          </View>
        );
      })}
      <Text style={s.pipelineNote}>
        You can leave this screen. Long videos take a few minutes.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 48 },
  headerAction: { padding: 6 },
  title: { color: colors.text, fontSize: 26, fontWeight: "800", lineHeight: 31, letterSpacing: -0.4 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 },
  meta: { color: colors.muted, fontSize: 14 },
  pipeline: { marginTop: 24, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, gap: 14 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  dot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  dotDone: { backgroundColor: colors.success, borderColor: colors.success },
  dotActive: { borderColor: colors.brand },
  stepLabel: { color: colors.faint, fontSize: 15, fontWeight: "500" },
  pipelineNote: { color: colors.muted, fontSize: 13, marginTop: 4 },
  errorBox: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,90,90,0.1)",
  },
  errorText: { color: colors.text, fontSize: 14, lineHeight: 20, flex: 1 },
  sectionRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 28, marginBottom: 12 },
  section: { color: colors.text, fontSize: 20, fontWeight: "700" },
  playAll: { color: colors.brand, fontSize: 15, fontWeight: "600" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, rowGap: 20 },
});
