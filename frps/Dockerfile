# Dockerfile
FROM alpine:3.19

ARG FRP_VERSION=0.61.1
ARG REGION_ID=us-east
ARG AUTH_SERVER_URL=http://control.mydomain.com:8000

RUN apk add --no-cache curl tar

RUN curl -L https://github.com/fatedier/frp/releases/download/v${FRP_VERSION}/frp_${FRP_VERSION}_linux_amd64.tar.gz \
    | tar -xz -C /tmp && \
    mv /tmp/frp_${FRP_VERSION}_linux_amd64/frps /usr/local/bin/frps && \
    rm -rf /tmp/frp_${FRP_VERSION}_linux_amd64

COPY frps.ini /etc/frp/frps.ini

RUN sed -i "s|{{AUTH_SERVER_URL}}|${AUTH_SERVER_URL}|g" /etc/frp/frps.ini

EXPOSE 7000 7001 8080 8443

CMD ["/usr/local/bin/frps", "-c", "/etc/frp/frps.ini"]
