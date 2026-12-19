FROM denoland/deno:2.2.0

WORKDIR /app/demo/lms
COPY packages/shared/src/api/permissions/catalog.ts /app/packages/shared/src/api/permissions/catalog.ts
COPY demo/lms/deno.json ./
COPY demo/lms/src ./src
RUN deno check src/main.ts

USER root
RUN mkdir -p /data && chown deno:deno /data
USER deno

ENV PORT=3100
ENV LMS_DATABASE_PATH=/data/lms.sqlite
EXPOSE 3100
ENTRYPOINT []
CMD ["deno", "task", "start"]
