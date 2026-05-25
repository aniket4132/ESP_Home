#!/usr/bin/with-contenv bashio

bashio::log.info "Starting RD-03D Zone Configurator..."

export CONFIG_DIR="/data"
export PORT=8099

# Read device IP from addon options (optional)
if bashio::config.has_value 'device_ip'; then
  export DEVICE_IP=$(bashio::config 'device_ip')
  bashio::log.info "Device IP: ${DEVICE_IP}"
fi

# Get ingress path
if bashio::var.true "$(bashio::addon.ingress)"; then
  export INGRESS_PATH=$(bashio::addon.ingress_entry)
  bashio::log.info "Ingress path: ${INGRESS_PATH}"
fi

cd /app/backend
exec node server.js
