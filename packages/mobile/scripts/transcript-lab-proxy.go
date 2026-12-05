package main

import (
	"flag"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"time"
)

func main() {
	listen := flag.String("listen", "", "explicit LAN IPv4 address and port")
	port := flag.Int("daemon-port", 0, "isolated loopback daemon port")
	flag.Parse()
	host, _, err := net.SplitHostPort(*listen)
	ip := net.ParseIP(host)
	if err != nil || ip.To4() == nil || !ip.IsPrivate() || *port < 1024 || *port > 65535 || *port == 31415 {
		log.Fatal("use a private LAN IPv4 listener and a separate lab daemon port")
	}
	target := &url.URL{Scheme: "http", Host: net.JoinHostPort("127.0.0.1", strconv.Itoa(*port))}
	proxy := &httputil.ReverseProxy{Rewrite: func(req *httputil.ProxyRequest) {
		req.SetURL(target)
		req.SetXForwarded()
	}}
	server := &http.Server{
		Addr:              *listen,
		ReadHeaderTimeout: 5 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			host, _, err := net.SplitHostPort(r.RemoteAddr)
			peer := net.ParseIP(host)
			if err != nil || peer == nil || peer.IsLoopback() {
				http.Error(w, "LAN peer required", http.StatusForbidden)
				return
			}
			proxy.ServeHTTP(w, r)
		}),
	}
	log.Fatal(server.ListenAndServe())
}
