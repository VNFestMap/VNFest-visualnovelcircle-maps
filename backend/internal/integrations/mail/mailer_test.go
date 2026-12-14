package mail

import (
	"context"
	"io"
	"mime"
	"net"
	stdmail "net/mail"
	"net/textproto"
	"strings"
	"testing"
	"time"
)

func TestEncodedMessagePreservesVerificationCode(t *testing.T) {
	mailer := New(Config{FromName: "VNFest（视觉小说学园祭）", FromAddr: "authentication@example.com"})
	for _, subject := range []string{"社交账号登录验证码", "邮箱验证码", "密码找回验证码"} {
		for _, newline := range []string{"\n", "\r\n"} {
			t.Run(subject+newline, func(t *testing.T) {
				body := "您的验证码是：012345" + newline + newline + "验证码 5 分钟内有效。如果不是您本人操作，请忽略此邮件。" + newline
				encoded := mailer.encodeMessage(Message{To: "reader@example.com", Subject: subject, Body: body})
				parsed, err := stdmail.ReadMessage(strings.NewReader(encoded))
				if err != nil {
					t.Fatalf("parse mail: %v", err)
				}
				decodedSubject, err := new(mime.WordDecoder).DecodeHeader(parsed.Header.Get("Subject"))
				if err != nil || decodedSubject != subject {
					t.Fatalf("subject = %q, error = %v", decodedSubject, err)
				}
				got, err := io.ReadAll(parsed.Body)
				if err != nil {
					t.Fatal(err)
				}
				want := strings.ReplaceAll(strings.ReplaceAll(body, "\r\n", "\n"), "\n", "\r\n") + "\r\n"
				if string(got) != want {
					t.Fatalf("parsed body = %q, want %q", got, want)
				}
				if strings.Contains(strings.ReplaceAll(encoded, "\r\n", ""), "\n") {
					t.Fatal("mail contains bare LF")
				}
			})
		}
	}
}

// Exercise the SMTP DATA path, not only the message encoder: a caller that
// accidentally bypasses encodeMessage must not reintroduce the missing code.
func TestSMTPDataPreservesVerificationCode(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	received := make(chan []byte, 1)
	serverErr := make(chan error, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			serverErr <- err
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		wire := textproto.NewConn(conn)
		if err := wire.PrintfLine("220 localhost test SMTP"); err != nil {
			serverErr <- err
			return
		}
		for {
			line, err := wire.ReadLine()
			if err != nil {
				serverErr <- err
				return
			}
			switch {
			case strings.HasPrefix(line, "EHLO"):
				err = wire.PrintfLine("250-localhost\r\n250 AUTH PLAIN")
			case strings.HasPrefix(line, "AUTH"):
				err = wire.PrintfLine("235 authenticated")
			case strings.HasPrefix(line, "MAIL"), strings.HasPrefix(line, "RCPT"):
				err = wire.PrintfLine("250 OK")
			case line == "DATA":
				if err = wire.PrintfLine("354 send message"); err == nil {
					var data []byte
					data, err = wire.ReadDotBytes()
					if err == nil {
						received <- data
						err = wire.PrintfLine("250 accepted")
					}
				}
			case line == "QUIT":
				serverErr <- wire.PrintfLine("221 bye")
				return
			default:
				err = wire.PrintfLine("500 unexpected command")
			}
			if err != nil {
				serverErr <- err
				return
			}
		}
	}()
	mailer := New(Config{Driver: "smtp", FromAddr: "sender@example.com", SMTPHost: "127.0.0.1", SMTPPort: listener.Addr().(*net.TCPAddr).Port, SMTPUser: "test", SMTPPass: "test"})
	body := "您的验证码是：012345\n\n验证码 5 分钟内有效。\n"
	if err := mailer.Send(context.Background(), Message{To: "reader@163.com", Subject: "邮箱验证码", Body: body}); err != nil {
		t.Fatal(err)
	}
	if err := <-serverErr; err != nil {
		t.Fatal(err)
	}
	parsed, err := stdmail.ReadMessage(strings.NewReader(string(<-received)))
	if err != nil {
		t.Fatalf("parse delivered mail: %v", err)
	}
	got, err := io.ReadAll(parsed.Body)
	if err != nil || string(got) != body+"\n" {
		t.Fatalf("delivered body = %q, error = %v", got, err)
	}
}
