#!/bin/sh
set -eu

# Chỉ chia sẻ chứng chỉ CA công khai với LMS và Nginx.
if [ ! -s /trust/ca.pem ] || [ ! -s "$HTTPS_KEY" ] || ! openssl x509 -checkend 86400 -noout -in "$HTTPS_CERT"; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj /CN=Attendance-Demo-CA \
    -keyout /tls/ca.key -out /trust/ca.pem
  openssl req -newkey rsa:2048 -nodes -subj /CN=attendance \
    -keyout "$HTTPS_KEY" -out /tls/attendance.csr
  echo 'subjectAltName=DNS:attendance' > /tls/extensions
  openssl x509 -req -in /tls/attendance.csr -CA /trust/ca.pem -CAkey /tls/ca.key \
    -days 825 -extfile /tls/extensions -out "$HTTPS_CERT"
fi
exec node dist/main.js
