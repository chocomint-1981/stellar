FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html /usr/share/nginx/html/index.html
COPY src /usr/share/nginx/html/src
COPY standalone /usr/share/nginx/html/standalone
COPY assets /usr/share/nginx/html/assets
COPY manifest.webmanifest /usr/share/nginx/html/manifest.webmanifest

EXPOSE 8080
