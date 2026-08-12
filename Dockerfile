# No RUN step and no dependencies: the platform builds this image with the network
# disabled, so everything must come from the base image or from this repository.
FROM node:22-alpine

WORKDIR /srv/app
COPY package.json server.js /srv/app/
COPY public /srv/app/public

ENV PORT=8080
EXPOSE 8080

CMD ["node", "server.js"]
