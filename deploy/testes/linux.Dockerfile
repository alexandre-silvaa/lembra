# Onde os testes rodam os scripts da VM: o mesmo Ubuntu, com o Docker da máquina de fora.
FROM docker:cli AS cli
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends age ca-certificates curl openssl && rm -rf /var/lib/apt/lists/*
COPY --from=cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
WORKDIR /repo
