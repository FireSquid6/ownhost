ARG JAVA_VERSION=21

FROM eclipse-temurin:${JAVA_VERSION}-jdk

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && \
    apt-get install -y \
    wget \
    curl \
    ca-certificates \
    unzip \
    && rm -rf /var/lib/apt/lists/*

# Install frp client
RUN FRP_VERSION=$(curl -s https://api.github.com/repos/fatedier/frp/releases/latest | grep -oP '"tag_name": "\K(.*)(?=")') && \
    wget -O /tmp/frp.tar.gz "https://github.com/fatedier/frp/releases/download/${FRP_VERSION}/frp_${FRP_VERSION#v}_linux_amd64.tar.gz" && \
    tar -xzf /tmp/frp.tar.gz -C /tmp && \
    mv /tmp/frp_*/frpc /usr/local/bin/frpc && \
    rm -rf /tmp/frp* && \
    chmod +x /usr/local/bin/frpc

# Install bun
RUN curl -fsSL https://bun.sh/install | bash && \
    ln -s /root/.bun/bin/bun /usr/local/bin/bun

# Create program directory mount point
RUN mkdir -p /program

# Copy entrypoint script
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

WORKDIR /app

ENTRYPOINT ["/entrypoint.sh"]
