ARG BUILD_FROM
FROM ${BUILD_FROM}

# Install Node.js
RUN apk add --no-cache nodejs npm

WORKDIR /app

# Copy backend and install dependencies
COPY backend/package.json ./backend/
RUN cd backend && npm install --omit=dev

# Copy all app files
COPY backend/ ./backend/
COPY frontend/ ./frontend/

# Copy s6 service definition (s6-overlay is already the entrypoint in HA base)
COPY rootfs /
