# Moving ClipForge's data to Supabase (free plan)

ClipForge signs people in with Firebase Auth and, until now, kept its data
in Cloud Firestore, whose free plan stops answering after 50,000 document
reads a day. Supabase's free plan has no daily read limit. Sign-in stays on
Firebase: Supabase accepts Firebase ID tokens through its Firebase
third-party auth integration.

The code runs on Firestore until the Supabase settings below are present,
so merging changes nothing by itself.

## Steps

1. **Create the project.** Supabase dashboard → New project (free plan; a
   region near the backend, e.g. Singapore). The free plan allows two active
   projects per organization; a project pauses after 7 days with no activity
   (the worker queries it every 5 minutes, which counts).
2. **Run the migrations**, in file-name order: `migrations/0001_init.sql`
   through `migrations/0026_firestore_era_columns.sql` (SQL editor, or
   `supabase db push`). 0025 switches user ids to Firebase UIDs and keys the
   row policies on them; 0026 adds the fields the app started writing on
   Firestore.
3. **Trust Firebase sign-in.** Authentication → Third-party auth → Add
   provider → Firebase, with the project id `clipforge-ai-8326b`.
4. **Copy the data** (from `backend/`, after Firestore's daily reset at
   3 PM Bangkok time, so the export's reads fit in that day's quota):

   ```
   node scripts/migrate-firestore-to-supabase.mjs export
   node scripts/migrate-firestore-to-supabase.mjs check
   node scripts/migrate-firestore-to-supabase.mjs load
   ```

   `export` needs `FIREBASE_SERVICE_ACCOUNT`; `check` and `load` need
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. `check` prints SQL for any
   field that has no column yet. Rows Postgres refuses are listed in
   `firestore-export/failed.jsonl` with the reason.
5. **Optional:** `node scripts/set-supabase-role-claims.mjs --write` gives
   every existing user the `role = "authenticated"` claim now. Without it the
   backend sets it on each user's next API call.
6. **Switch.** Backend and worker: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
   Website: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Then
   redeploy. The boot log says `[db] data store: Supabase Postgres`.

Anything written to Firestore between `export` and the switch is not copied:
run `export` and `load` again just before switching, or switch right after
loading.

To go back, remove the four settings and redeploy; Firestore still has the
data as it was at the switch.
