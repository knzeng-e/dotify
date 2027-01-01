package main

import (
	"errors"
	"net"
	"testing"
	"time"

	"github.com/pion/turn/v5"
)

func TestLocalCredentialAndPermission(t *testing.T) {
	user, pass := randomText(), randomText()
	here := &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 10000}
	elsewhere := &net.UDPAddr{IP: net.IPv4(192, 0, 2, 1), Port: 10001}
	auth := authenticate(user, pass)
	if _, key, ok := auth(&turn.RequestAttributes{Username: user, Realm: realm, SrcAddr: here}); !ok || len(key) == 0 {
		t.Fatal("valid client rejected")
	}
	for _, req := range []turn.RequestAttributes{
		{Username: user, Realm: realm, SrcAddr: elsewhere},
		{Username: user, Realm: "other", SrcAddr: here},
		{Username: randomText(), Realm: realm, SrcAddr: here},
	} {
		if _, key, ok := auth(&req); ok || key != nil {
			t.Fatal("unexpected credential acceptance")
		}
	}
	if !permission(here, here.IP) || permission(here, elsewhere.IP) || permission(elsewhere, here.IP) {
		t.Fatal("unexpected permission")
	}
}

func TestOnlyLiveUDPAllocationsCanExchangeTraffic(t *testing.T) {
	p := &pool{sockets: make(map[int]*socket)}
	for _, conf := range []turn.AllocateListenerConfig{{Network: "udp6"}, {Network: "tcp4"}, {Network: "udp4", RequestedPort: 12345}} {
		if _, _, err := p.AllocatePacketConn(conf); !errors.Is(err, denied) {
			t.Fatal("unexpected allocation")
		}
	}
	if _, _, err := p.AllocateListener(turn.AllocateListenerConfig{}); !errors.Is(err, denied) {
		t.Fatal("listener allowed")
	}
	if _, err := p.AllocateConn(turn.AllocateConnConfig{}); !errors.Is(err, denied) {
		t.Fatal("TCP allowed")
	}
	open := func() (net.PacketConn, net.Addr) {
		t.Helper()
		conn, addr, err := p.AllocatePacketConn(turn.AllocateListenerConfig{Network: "udp4"})
		if err != nil || !local(addr) {
			t.Fatal("allocation failed")
		}
		t.Cleanup(func() { conn.Close() })
		return conn, addr
	}
	first, a := open()
	second, b := open()
	unrelated, err := net.ListenPacket("udp4", loopback)
	if err != nil {
		t.Fatal(err)
	}
	defer unrelated.Close()
	for _, addr := range []net.Addr{a, unrelated.LocalAddr()} {
		if _, err := first.WriteTo([]byte("x"), addr); !errors.Is(err, denied) {
			t.Fatal("unrelated target allowed")
		}
	}
	if _, err := unrelated.WriteTo([]byte("z"), b); err != nil {
		t.Fatal(err)
	}
	if _, err := first.WriteTo([]byte("y"), b); err != nil {
		t.Fatal(err)
	}
	second.SetReadDeadline(time.Now().Add(2 * time.Second))
	var got [1]byte
	n, src, err := second.ReadFrom(got[:])
	if err != nil || n != 1 || src.String() != a.String() || got[0] != 'y' || p.packets != 1 {
		t.Fatal("unexpected datagram")
	}
	second.Close()
	if _, err := first.WriteTo([]byte("x"), b); !errors.Is(err, denied) {
		t.Fatal("retired peer allowed")
	}
	for p.allocations < 8 {
		open()
	}
	if _, _, err := p.AllocatePacketConn(turn.AllocateListenerConfig{Network: "udp4"}); !errors.Is(err, denied) {
		t.Fatal("allocation limit ignored")
	}
}
