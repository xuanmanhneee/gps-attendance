#!/bin/sh
set -eu

delay="${NETWORK_DELAY_MS:-50}"
jitter="${NETWORK_JITTER_MS:-10}"
loss="${NETWORK_LOSS_PERCENT:-0}"

ip link add ifb0 type ifb
ip link set ifb0 up
tc qdisc add dev eth0 handle ffff: ingress
tc filter add dev eth0 parent ffff: protocol all u32 match u32 0 0 action mirred egress redirect dev ifb0
tc qdisc replace dev eth0 root netem delay "${delay}ms" "${jitter}ms" loss "${loss}%"
tc qdisc replace dev ifb0 root netem delay "${delay}ms" "${jitter}ms" loss "${loss}%"

exec k6 "$@"
