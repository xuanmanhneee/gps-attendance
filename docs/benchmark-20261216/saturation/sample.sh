set -eu
cd /sys/fs/cgroup
while true; do
  read t rest </proc/uptime
  read key cpu <cpu.stat
  read mem <memory.current
  echo "$t $cpu $mem"
  sleep 0.25
done > "/meter/$1"