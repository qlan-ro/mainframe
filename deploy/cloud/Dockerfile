# syntax=docker/dockerfile:1
# Build context: packages/core-rs
FROM rust:1.100.1-slim-trixie AS build
ARG TARGETARCH
WORKDIR /src
COPY . .
ENV CARGO_INCREMENTAL=0 CARGO_PROFILE_RELEASE_STRIP=symbols
RUN --mount=type=cache,id=cloud-target-$TARGETARCH,target=/src/target \
    --mount=type=cache,id=cloud-registry-$TARGETARCH,target=/usr/local/cargo/registry \
    cargo build --release --locked -p mainframe-cloud --bin mainframe-cloud \
    && install -D target/release/mainframe-cloud /out/mainframe-cloud \
    && mkdir /out/data

FROM debian:trixie-slim
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /out/mainframe-cloud /usr/local/bin/mainframe-cloud
COPY --from=build --chown=10001:10001 --chmod=0700 /out/data /data
ENV MAINFRAME_CLOUD_DATABASE=/data/cloud.db \
    MAINFRAME_CLOUD_BIND=0.0.0.0 \
    MAINFRAME_CLOUD_PORT=8080
USER 10001:10001
VOLUME /data
EXPOSE 8080
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
    CMD ["mainframe-cloud", "health"]
ENTRYPOINT ["mainframe-cloud"]
