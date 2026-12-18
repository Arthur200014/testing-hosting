# Sourced only by the gated hosted control wrapper. Own all namespace state.
private_setup(){
  stage=OWNED_NAMESPACES
  uid=$(id -u); gid=$(id -g)
  parent_namespace=$(readlink /proc/self/ns/net)
  local prefix="sat-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}" ns address entry dev network via
  service="$prefix-s"; teacher="$prefix-t"; pupil="$prefix-p"
  sudo -n mkdir -p -m 0755 -- /etc/netns
  for ns in "$service" "$teacher" "$pupil"; do
    [[ ! -e "/etc/netns/$ns" ]]
    sudo -n ip netns add "$ns"; namespaces+=("$ns")
    # IPv4 configuration can be inherited from the runner; these owned namespaces are not routers.
    sudo -n ip netns exec "$ns" sysctl -q -w net.ipv4.ip_forward=0
    sudo -n mkdir -m 0755 -- "/etc/netns/$ns"; hosts+=("$ns")
    printf '127.0.0.1 localhost\n10.77.0.2 video-preview.tas.test\n10.77.0.3 media.tas.test\n10.77.0.4 turn.tas.test\n::1 localhost ip6-localhost\n' |
      sudo -n tee "/etc/netns/$ns/hosts" >/dev/null
    sudo -n ip -n "$ns" link set lo up
  done
  stage=LINK_ROUTES
  sudo -n ip -n "$service" link add sa08st type veth peer name sa08ct netns "$teacher"
  sudo -n ip -n "$service" link add sa08sp type veth peer name sa08cp netns "$pupil"
  for entry in '10.77.1.1/30:sa08st' '10.77.2.1/30:sa08sp' '10.77.0.2/32:sa08st' '10.77.0.3/32:sa08st' '10.77.0.4/32:sa08st'; do
    sudo -n ip -n "$service" -4 address add "${entry%:*}" dev "${entry#*:}"
  done
  sudo -n ip -n "$teacher" -4 address add 10.77.1.2/30 dev sa08ct
  sudo -n ip -n "$pupil" -4 address add 10.77.2.2/30 dev sa08cp
  for entry in "$service:sa08st" "$service:sa08sp" "$teacher:sa08ct" "$pupil:sa08cp"; do
    sudo -n ip -n "${entry%:*}" link set "${entry#*:}" up
  done
  for address in 10.77.0.2/32 10.77.0.3/32 10.77.0.4/32; do
    sudo -n ip -n "$teacher" -4 route add "$address" via 10.77.1.1 dev sa08ct
    sudo -n ip -n "$pupil" -4 route add "$address" via 10.77.2.1 dev sa08cp
  done
  stage=ACL_AND_ISOLATION
  sudo -n ip netns exec "$service" nft -f - <<'SA08_NAT'
table ip sa08_local_tls {
  chain inbound {
    type nat hook prerouting priority dstnat; policy accept;
    ip daddr 10.77.0.2 tcp dport 443 dnat to 10.77.0.2:24443
    ip daddr 10.77.0.3 tcp dport 443 dnat to 10.77.0.3:24444
    ip daddr 10.77.0.4 tcp dport 443 dnat to 10.77.0.3:24445
  }
  chain local {
    type nat hook output priority dstnat; policy accept;
    ip daddr 10.77.0.2 tcp dport 443 dnat to 10.77.0.2:24443
    ip daddr 10.77.0.3 tcp dport 443 dnat to 10.77.0.3:24444
    ip daddr 10.77.0.4 tcp dport 443 dnat to 10.77.0.3:24445
  }
}
SA08_NAT
  for ns in "$teacher" "$pupil"; do
    sudo -n ip netns exec "$ns" nft -f "$control/client.nft"
    [[ $(sudo -n ip netns exec "$ns" nft list table inet sa08_turn_client | grep -c 'policy drop;') -eq 2 ]]
  done
  for ns in "$service" "$teacher" "$pupil"; do
    [[ -z $(sudo -n ip -n "$ns" -4 route show default) && -z $(sudo -n ip -n "$ns" -6 route show default) ]]
    [[ $(sudo -n ip netns exec "$ns" cat /proc/sys/net/ipv4/ip_forward) == 0 ]]
    [[ $(sudo -n ip netns exec "$ns" cat /proc/sys/net/ipv6/conf/all/forwarding) == 0 ]]
  done
  [[ $(ip_names "$service") == lo,sa08sp,sa08st && $(ip_names "$teacher") == lo,sa08ct && $(ip_names "$pupil") == lo,sa08cp ]]
  for entry in "$teacher:sa08ct:10.77.1.0/30:10.77.1.1" "$pupil:sa08cp:10.77.2.0/30:10.77.2.1"; do
    IFS=: read -r ns dev network via <<<"$entry"
    sudo -n ip -n "$ns" -j -4 route show table main | jq -e --arg dev "$dev" --arg via "$via" --arg direct "$network" '
      length==4 and all(.[]; .dev==$dev) and
      ([ .[] | select(.gateway==$via) | (.dst | sub("/32$";"")) ] | sort) == ["10.77.0.2","10.77.0.3","10.77.0.4"] and
      ([ .[] | select(.gateway==null) | .dst ]) == [$direct]' >/dev/null
  done
  sn=$(ns_id "$service"); tn=$(ns_id "$teacher"); pn=$(ns_id "$pupil")
  [[ $(printf '%s\n' "$parent_namespace" "$sn" "$tn" "$pn" | sort -u | wc -l) -eq 4 ]]
}
ip_names(){ sudo -n ip -n "$1" -j link show | jq -r '.[].ifname' | sort | paste -sd,; }
ns_id(){ sudo -n ip netns exec "$1" readlink /proc/self/ns/net; }
clean_owned() {
  local ok=0 ns pid signal
  for ns in "${namespaces[@]}"; do
    if [[ -n $(sudo -n ip netns pids "$ns" 2>/dev/null || :) ]]; then
      for signal in TERM KILL; do
        while IFS= read -r pid; do
          [[ "$pid" =~ ^[0-9]+$ ]] && sudo -n kill "-$signal" "$pid" >/dev/null 2>&1 || :
        done < <(sudo -n ip netns pids "$ns" 2>/dev/null || :)
        sleep 1
      done
      ok=1
    fi
    sudo -n ip netns del "$ns" >/dev/null 2>&1 || ok=1
  done
  namespaces=()
  for ns in "${hosts[@]}"; do
    sudo -n rm -f -- "/etc/netns/$ns/hosts" >/dev/null 2>&1 || ok=1
    sudo -n rmdir -- "/etc/netns/$ns" >/dev/null 2>&1 || ok=1
  done
  hosts=()
  return "$ok"
}

