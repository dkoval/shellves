# The final image receives only generated, public, static files.
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e AS build
WORKDIR /build
# .dockerignore limits this to the compiler, public artwork and configuration.
COPY . /build/
RUN if [ -f shellves.toml ]; then config=shellves.toml; else config=examples/static.toml; fi \
    && python3 -I -B shellves build --config "$config" --output /build/site

FROM nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03
COPY --from=build /build/site/ /usr/share/nginx/html/
