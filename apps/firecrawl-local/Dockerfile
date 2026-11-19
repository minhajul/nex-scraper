# Firecrawl Local (https://docs.firecrawl.dev/quickstarts/firecrawl-local),
# run as a sidecar of the scraper worker. Only the v2 scrape and crawl API is used.
#
# Chrome is left out by default: pages are fetched without running JavaScript,
# and pages that need it come back with a warning. To render them, build with
# --build-arg WITH_CHROME=true and follow "Enabling JavaScript rendering" in the README.

FROM rust:1.98-slim-trixie AS build
ARG FIRECRAWL_LOCAL_VERSION=0.1.0
RUN apt-get update \
  && apt-get install -y --no-install-recommends build-essential \
  && rm -rf /var/lib/apt/lists/*
RUN cargo install firecrawl-local --version "${FIRECRAWL_LOCAL_VERSION}" --locked --root /out

FROM debian:trixie-slim
ARG WITH_CHROME=false
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
     $(if [ "$WITH_CHROME" = true ]; then echo chromium fonts-liberation; fi) \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/bin/firecrawl-local /usr/local/bin/firecrawl-local
# Nothing is sent to Firecrawl Cloud. The browser is used only when one is installed.
ENV FIRECRAWL_CLOUD=off \
    FIRECRAWL_LOCAL_BROWSER=auto \
    FIRECRAWL_LOCAL_HOME=/tmp/firecrawl-local \
    HOME=/tmp/firecrawl-local
USER 1000:1000
EXPOSE 3002
ENTRYPOINT ["firecrawl-local"]
CMD ["serve"]
