import { router, Stack } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text } from "react-native";
import { ProjectCard } from "@/components/ProjectCard";
import { isProjectBusy } from "@/components/status";
import { Button, EmptyState } from "@/components/ui";
import { colors } from "@/lib/theme";
import type { Project } from "@/lib/types";
import { useApi } from "@/lib/useApi";

export default function Home() {
  const [query, setQuery] = useState("");
  const { data, error, loading, refreshing, refresh } = useApi<{ projects: Project[] }>(
    "/api/projects",
    { pollMs: 10000, shouldPoll: (d) => d.projects.some(isProjectBusy) }
  );

  const projects = useMemo(() => {
    const all = data?.projects ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((p) => (p.title ?? p.source_url ?? "").toLowerCase().includes(q));
  }, [data, query]);

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: "Search projects",
            onChangeText: (e) => setQuery(e.nativeEvent.text),
            onCancelButtonPress: () => setQuery(""),
            tintColor: colors.brand,
          },
        }}
      />
      <FlatList
        data={projects}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => <ProjectCard project={item} />}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: 8, paddingBottom: 32, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 80 }} color={colors.muted} />
          ) : error && !data ? (
            <EmptyState
              icon="wifi.exclamationmark"
              title="Couldn't load your projects"
              body={error}
              action={<Button title="Try again" variant="secondary" onPress={refresh} />}
            />
          ) : query ? (
            <Text style={styles.noMatch}>No projects match “{query}”.</Text>
          ) : (
            <EmptyState
              icon="sparkles"
              title="Make your first clips"
              body="Paste a YouTube link or pick a video. ClipForge finds the best moments and adds captions."
              action={
                <Button title="New project" icon="plus" onPress={() => router.navigate("/create")} />
              }
            />
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  noMatch: { color: colors.muted, textAlign: "center", marginTop: 60, fontSize: 15 },
});
