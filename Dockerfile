FROM ubuntu:latest
LABEL authors="sofro"

ENTRYPOINT ["top", "-b"]