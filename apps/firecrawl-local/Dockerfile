# Firecrawl Local (https://docs.firecrawl.dev/quickstarts/firecrawl-local),
# run as a sidecar of the scraper worker. Only the v2 scrape and crawl API is used.
#
# Chrome is left out by default: pages are fetched without running JavaScript,
# and pages that need it come back with a warning. To render them, build with
# --build-arg WITH_CHROME=true and follow "Enabling JavaScript rendering" in the README.

FROM rust:1.98-slim-trixie AS build
RUN apt-get update \
  && apt-get install -y --no-install-recommends build-essential \
  && rm -rf /var/lib/apt/lists/*
ARG FIRECRAWL_LOCAL_VERSION=0.1.1
# The registry and the compiled artefacts live in cache mounts, so a rebuild reuses
# them instead of compiling every crate again. Cache mounts are not part of the
# image: the binary is installed to /out, which is.
ENV CARGO_TARGET_DIR=/cargo-target \
    # The crate's release profile asks for fat LTO in one codegen unit, which makes the final link
    # slow, single-threaded and memory-hungry. Thin LTO across 16 units compiles about 40% faster
    # (measured: 248s against 409s cold) for a binary 5 MB larger.
    CARGO_PROFILE_RELEASE_LTO=thin \
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16
RUN --mount=type=cache,id=cargo-registry,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,id=cargo-git,target=/usr/local/cargo/git,sharing=locked \
    --mount=type=cache,id=firecrawl-local-target,target=/cargo-target,sharing=locked \
    cargo install firecrawl-local --version "${FIRECRAWL_LOCAL_VERSION}" --locked --root /out

FROM debian:trixie-slim
ARG WITH_CHROME=false
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
     $(if [ "$WITH_CHROME" = true ]; then echo chromium fonts-liberation; fi) \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/bin/firecrawl-local /usr/local/bin/firecrawl-local
# Nothing is sent to Firecrawl Cloud. This is required, not a default: since 0.1.1, `serve` without
# FIRECRAWL_CLOUD passes search and pages it cannot load to Firecrawl Cloud, even with no API key.
# The browser is used only when one is installed.
ENV FIRECRAWL_CLOUD=off \
    FIRECRAWL_LOCAL_BROWSER=auto \
    FIRECRAWL_LOCAL_HOME=/tmp/firecrawl-local \
    HOME=/tmp/firecrawl-local
USER 1000:1000
EXPOSE 3002
ENTRYPOINT ["firecrawl-local"]
CMD ["serve"]
