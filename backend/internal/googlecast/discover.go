package googlecast

import (
	"context"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/miekg/dns"
)

const (
	service     = "_googlecast._tcp.local."
	askEvery    = 10 * time.Second
	answerWait  = 3 * time.Second
	unicastFlag = 1 << 15
)

var mdnsGroup = &net.UDPAddr{IP: net.IPv4(224, 0, 0, 251), Port: 5353}

// Device is a Cast device, or a group of them, in the network.
type Device struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Model string `json:"model,omitempty"`
	// AudioOnly is true for a device without a screen, like a speaker or a group.
	AudioOnly bool `json:"audioOnly,omitempty"`
	// Addr is where the device takes connections, host and port.
	Addr string `json:"addr"`
}

// Discover asks the networks of this machine for Cast devices until ctx ends, and calls found
// with every answer. It finds nothing where the system lets a program not list its networks,
// as on Android: there the system has to do the asking.
func Discover(ctx context.Context, found func(Device)) {
	for {
		for _, ip := range localIPs() {
			go ask(ctx, ip, found)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(askEvery):
		}
	}
}

func localIPs() []net.IP {
	interfaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var ips []net.IP
	for _, it := range interfaces {
		isVirtual := strings.HasPrefix(it.Name, "veth") || strings.HasPrefix(it.Name, "br-") || strings.HasPrefix(it.Name, "docker")
		if isVirtual || it.Flags&net.FlagUp == 0 || it.Flags&net.FlagMulticast == 0 || it.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := it.Addrs()
		for _, addr := range addrs {
			if network, ok := addr.(*net.IPNet); ok && network.IP.To4() != nil {
				ips = append(ips, network.IP)
			}
		}
	}
	return ips
}

// ask sends one question from ip and takes the answers that come back to it directly.
func ask(ctx context.Context, ip net.IP, found func(Device)) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: ip})
	if err != nil {
		return
	}
	defer func() { _ = conn.Close() }()
	question := new(dns.Msg)
	question.Question = []dns.Question{{Name: service, Qtype: dns.TypePTR, Qclass: dns.ClassINET | unicastFlag}}
	packed, err := question.Pack()
	if err != nil {
		return
	}
	if _, err := conn.WriteToUDP(packed, mdnsGroup); err != nil {
		return
	}
	_ = conn.SetReadDeadline(time.Now().Add(answerWait))
	buffer := make([]byte, 65535)
	for ctx.Err() == nil {
		n, _, err := conn.ReadFromUDP(buffer)
		if err != nil {
			return
		}
		answer := new(dns.Msg)
		if answer.Unpack(buffer[:n]) != nil {
			continue
		}
		for _, device := range devices(append(answer.Answer, answer.Extra...)) {
			found(device)
		}
	}
}

func devices(records []dns.RR) []Device {
	type instance struct {
		host string
		port uint16
		text map[string]string
	}
	instances := map[string]*instance{}
	hosts := map[string]net.IP{}
	get := func(name string) *instance {
		if instances[name] == nil {
			instances[name] = &instance{text: map[string]string{}}
		}
		return instances[name]
	}
	for _, record := range records {
		switch r := record.(type) {
		case *dns.PTR:
			if strings.EqualFold(r.Hdr.Name, service) {
				get(r.Ptr)
			}
		case *dns.SRV:
			it := get(r.Hdr.Name)
			it.host, it.port = r.Target, r.Port
		case *dns.TXT:
			it := get(r.Hdr.Name)
			for _, entry := range r.Txt {
				if key, value, ok := strings.Cut(unescape(entry), "="); ok {
					it.text[key] = value
				}
			}
		case *dns.A:
			hosts[r.Hdr.Name] = r.A
		}
	}
	var found []Device
	for name, it := range instances {
		ip := hosts[it.host]
		if !strings.HasSuffix(strings.ToLower(name), service) || ip == nil || it.port == 0 || it.text["fn"] == "" {
			continue
		}
		// the first bit of the capabilities says that the device shows video
		capabilities, err := strconv.Atoi(it.text["ca"])
		found = append(found, Device{
			ID:        it.text["id"],
			Name:      it.text["fn"],
			Model:     it.text["md"],
			AudioOnly: err == nil && capabilities&1 == 0,
			Addr:      net.JoinHostPort(ip.String(), strconv.Itoa(int(it.port))),
		})
	}
	return found
}

// unescape takes back how the DNS library writes the bytes of a text that are no ASCII: \DDD
func unescape(text string) string {
	if !strings.Contains(text, `\`) {
		return text
	}
	var plain []byte
	for i := 0; i < len(text); i++ {
		if text[i] != '\\' || i+1 >= len(text) {
			plain = append(plain, text[i])
			continue
		}
		if i+3 < len(text) {
			if code, err := strconv.Atoi(text[i+1 : i+4]); err == nil && code < 256 {
				plain = append(plain, byte(code))
				i += 3
				continue
			}
		}
		i++
		plain = append(plain, text[i])
	}
	return string(plain)
}
