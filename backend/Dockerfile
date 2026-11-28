FROM node:22-alpine
RUN apk add --no-cache ca-certificates wget
WORKDIR /app
RUN mkdir -p /app/certs && wget -q -O /app/certs/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
COPY package*.json ./
RUN npm install --omit=dev
COPY src ./src
ENV NODE_ENV=production
EXPOSE 4000
CMD ["npm", "start"]
