// Private two-browser TURN test. No configurable address, public peers or
// reusable credentials. This executable is never part of the application.
package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"sync"
	"time"

	"github.com/pion/logging"
	"github.com/pion/turn/v5"
)

const realm = "dotify.test"
const loopback = "127.0.0.1:0"

var denied = errors.New("outside the local relay test")

type pool struct {
	sync.Mutex
	sockets     map[int]*socket
	packets     uint64
	allocations int
}

type socket struct {
	net.PacketConn
	pool *pool
	port int
}

func local(addr net.Addr) bool {
	a, ok := addr.(*net.UDPAddr)
	return ok && a != nil && a.IP.Equal(net.IPv4(127, 0, 0, 1))
}

func permission(client net.Addr, peer net.IP) bool {
	return local(client) && peer.Equal(net.IPv4(127, 0, 0, 1))
}

// TURN permissions are IP-scoped. Also constrain ports to active allocations
// in this exact process, so other local services cannot be used as peers.
func (s *socket) peer(addr net.Addr) bool {
	if !local(addr) {
		return false
	}
	other := s.pool.sockets[addr.(*net.UDPAddr).Port]
	return s.pool.sockets[s.port] == s && other != nil && other != s
}

func (s *socket) WriteTo(p []byte, addr net.Addr) (int, error) {
	s.pool.Lock()
	defer s.pool.Unlock()
	if !s.peer(addr) {
		return 0, denied
	}
	n, err := s.PacketConn.WriteTo(p, addr)
	if err == nil && n > 0 {
		s.pool.packets++
	}
	return n, err
}

func (s *socket) ReadFrom(p []byte) (int, net.Addr, error) {
	for {
		n, addr, err := s.PacketConn.ReadFrom(p)
		if err != nil {
			return n, addr, err
		}
		s.pool.Lock()
		ok := s.peer(addr)
		s.pool.Unlock()
		if ok {
			return n, addr, nil
		}
	}
}

func (s *socket) Close() error {
	s.pool.Lock()
	defer s.pool.Unlock()
	if s.pool.sockets[s.port] == s {
		delete(s.pool.sockets, s.port)
	}
	return s.PacketConn.Close()
}

func (*pool) Validate() error { return nil }
func (*pool) AllocateListener(turn.AllocateListenerConfig) (net.Listener, net.Addr, error) {
	return nil, nil, denied
}
func (*pool) AllocateConn(turn.AllocateConnConfig) (net.Conn, error) { return nil, denied }

func (p *pool) AllocatePacketConn(c turn.AllocateListenerConfig) (net.PacketConn, net.Addr, error) {
	p.Lock()
	defer p.Unlock()
	if c.Network != "udp4" || c.RequestedPort != 0 || p.allocations >= 8 {
		return nil, nil, denied
	}
	conn, err := net.ListenPacket("udp4", loopback)
	if err != nil {
		return nil, nil, err
	}
	port := conn.LocalAddr().(*net.UDPAddr).Port
	s := &socket{conn, p, port}
	p.sockets[port] = s
	p.allocations++
	return s, conn.LocalAddr(), nil
}

func randomText() string {
	var b [24]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func authenticate(user, password string) turn.AuthHandler {
	key := turn.GenerateAuthKey(user, realm, password)
	return func(r *turn.RequestAttributes) (string, []byte, bool) {
		if r.Username != user || r.Realm != realm || !local(r.SrcAddr) {
			return "", nil, false
		}
		return user, key, true
	}
}

func run() error {
	// Only disclose the one-run password to the browser harness via its pipe.
	info, err := os.Stdout.Stat()
	if err != nil || info.Mode()&(os.ModeNamedPipe|os.ModeSocket) == 0 {
		return denied
	}
	listener, err := net.ListenPacket("udp4", loopback)
	if err != nil {
		return err
	}
	defer listener.Close()
	user, password := randomText(), randomText()
	p := &pool{sockets: make(map[int]*socket)}
	log := logging.NewDefaultLoggerFactory()
	log.Writer = io.Discard
	srv, err := turn.NewServer(turn.ServerConfig{
		Realm: realm, AuthHandler: authenticate(user, password), LoggerFactory: log,
		PacketConnConfigs: []turn.PacketConnConfig{{
			PacketConn: listener, RelayAddressGenerator: p, PermissionHandler: permission,
		}},
	})
	if err != nil {
		return err
	}
	defer srv.Close()
	out := json.NewEncoder(os.Stdout)
	err = out.Encode(map[string]string{
		"urls":     "turn:" + listener.LocalAddr().String() + "?transport=udp",
		"username": user, "credential": password,
	})
	if err != nil {
		return err
	}
	stopped := make(chan struct{})
	go func() { var b [1]byte; os.Stdin.Read(b[:]); close(stopped) }()
	select {
	case <-time.After(90 * time.Second):
		return denied
	case <-stopped:
		p.Lock()
		defer p.Unlock()
		return out.Encode(map[string]uint64{"allocations": uint64(p.allocations), "packets": p.packets})
	}
}

func main() {
	if run() != nil {
		os.Exit(1)
	}
}
