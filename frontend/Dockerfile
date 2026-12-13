FROM node:20-alpine
WORKDIR /app
# Install from the ROOT lockfile (npm workspaces): the frontend has no lockfile
# of its own, and a bare `npm install` floats to the newest transitive deps.
# That broke the build once (csstype 3.2.4 vs framer-motion 11 types) while
# Vercel, which uses the lockfile, built the same commit fine. `npm ci`
# validates every workspace manifest, so all three package.json files are
# copied, but only the frontend's dependencies are installed.
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/
COPY worker/package.json worker/
RUN npm ci --workspace frontend --include-workspace-root=false --no-audit --no-fund
COPY frontend/. frontend/
WORKDIR /app/frontend
# NEXT_PUBLIC_* vars are inlined at build time — pass them as build args.
ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ARG NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ARG NEXT_PUBLIC_FIREBASE_APP_ID
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_R2_PUBLIC_BASE_URL
ENV NEXT_PUBLIC_FIREBASE_API_KEY=$NEXT_PUBLIC_FIREBASE_API_KEY \
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN \
    NEXT_PUBLIC_FIREBASE_PROJECT_ID=$NEXT_PUBLIC_FIREBASE_PROJECT_ID \
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=$NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET \
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=$NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID \
    NEXT_PUBLIC_FIREBASE_APP_ID=$NEXT_PUBLIC_FIREBASE_APP_ID \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_R2_PUBLIC_BASE_URL=$NEXT_PUBLIC_R2_PUBLIC_BASE_URL
RUN npm run build
# Bound the production server heap for the 512 MB web-service target. Set this
# after the build so Next.js retains enough memory for compilation.
ENV NODE_OPTIONS=--max-old-space-size=256
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
