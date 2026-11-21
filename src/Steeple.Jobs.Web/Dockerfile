# syntax=docker/dockerfile:1

# Built from the repository root: the bundle imports the sign-in modules from
# the venue project and copies its two legal pages (vite.config.js).

FROM node:24.14.1-alpine3.23 AS build
WORKDIR /src/Steeple.Jobs.Web

COPY src/Steeple.Jobs.Web/package.json src/Steeple.Jobs.Web/package-lock.json ./
RUN npm ci --omit=dev

COPY src/Steeple.Jobs.Web/ ./
COPY src/Steeple.Web.v2/src/data/ /src/Steeple.Web.v2/src/data/
COPY src/Steeple.Web.v2/public/terms.html src/Steeple.Web.v2/public/privacy.html /src/Steeple.Web.v2/public/

# The same client ids and bot-check key as the venue image: both sites are one
# origin over one API (docs/runbooks/sso-and-turnstile.md). An empty id means
# that provider is not offered.
ARG VITE_GOOGLE_CLIENT_ID=
ARG VITE_APPLE_CLIENT_ID=
ARG VITE_APPLE_REDIRECT_URI=
ARG VITE_TURNSTILE_MODE=
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_APPLE_CLIENT_ID=$VITE_APPLE_CLIENT_ID \
    VITE_APPLE_REDIRECT_URI=$VITE_APPLE_REDIRECT_URI

RUN --mount=type=secret,id=TURNSTILE_SITE_KEY,env=VITE_TURNSTILE_SITE_KEY \
    test -n "$VITE_APPLE_CLIENT_ID" \
    && test -n "$VITE_APPLE_REDIRECT_URI" \
    && if [ "$VITE_TURNSTILE_MODE" = "disabled" ]; then \
         test -z "$VITE_TURNSTILE_SITE_KEY"; \
       elif [ "$VITE_TURNSTILE_MODE" = "enabled" ]; then \
         test -n "$VITE_TURNSTILE_SITE_KEY"; \
       else \
         false; \
       fi \
    && npm run build

FROM nginx:1.31.3-alpine3.24 AS final
RUN rm -f /usr/share/nginx/html/50x.html /usr/share/nginx/html/index.html
COPY src/Steeple.Jobs.Web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build --chown=nginx:nginx /src/Steeple.Jobs.Web/dist/ /usr/share/nginx/html/

# Where nginx finds the API. Compose and production leave it alone; a local run
# of this image beside an API on the host builds with another address
# (docs/contracts/web-jobs.md, Running the image alone).
ARG API_UPSTREAM=api:8080
RUN sed -i "s|http://api:8080|http://${API_UPSTREAM}|g" /etc/nginx/conf.d/default.conf \
    && sed -i '/^user /d' /etc/nginx/nginx.conf \
    && touch /var/run/nginx.pid \
    && chown nginx:nginx /var/run/nginx.pid \
    && chown -R nginx:nginx /var/cache/nginx

EXPOSE 8080
USER nginx
ENTRYPOINT ["nginx", "-g", "daemon off;"]
