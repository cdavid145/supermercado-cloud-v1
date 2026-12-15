FROM nginx:alpine
COPY nginx.azure.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["/bin/sh", "-c", "NAMESERVER=$(awk '/^nameserver [0-9]+[.]/ {print $2; exit}' /etc/resolv.conf); [ -z \"$NAMESERVER\" ] && NAMESERVER=168.63.129.16; sed -i \"s|__RESOLVER__|$NAMESERVER|g\" /etc/nginx/conf.d/default.conf && exec nginx -g 'daemon off;'"]
