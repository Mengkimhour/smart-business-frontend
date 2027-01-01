root /usr/share/nginx/html;

# The API and the health checks go to PHP-FPM. Laravel sets its own headers there.
location ~ ^/(api|health)(/|$) {
    # Laravel sends its own security headers
    include /etc/nginx/sbs/hsts.inc;

    set $sbs_app app:9000;
    fastcgi_pass $sbs_app;
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME /var/www/html/public/index.php;
    fastcgi_param SCRIPT_NAME /index.php;
    fastcgi_param DOCUMENT_ROOT /var/www/html/public;
    fastcgi_param HTTPS $sbs_https if_not_empty;
    # Already used above. A visitor must not send them to the application.
    fastcgi_param HTTP_X_FORWARDED_FOR "";
    fastcgi_param HTTP_X_FORWARDED_PROTO "";
    fastcgi_param HTTP_X_FORWARDED_HOST "";
    fastcgi_connect_timeout 3s;
    fastcgi_read_timeout 60s;
    fastcgi_hide_header X-Powered-By;
}

# Uploaded pictures, and nothing else from this folder
location ~ ^/storage/(.+\.(?:png|jpe?g|webp|gif))$ {
    alias /srv/uploads/public/$1;
    add_header Content-Security-Policy "default-src 'none'; sandbox" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Cache-Control "public, max-age=604800";
    include /etc/nginx/sbs/hsts.inc;
    access_log off;
}
location /storage/ {
    include /etc/nginx/sbs/headers.inc;
    return 404;
}

# The names of these files change with their content
location /assets/ {
    try_files $uri =404;
    include /etc/nginx/sbs/headers.inc;
    add_header Cache-Control "public, max-age=31536000, immutable";
    access_log off;
}

location ~ /\. {
    include /etc/nginx/sbs/headers.inc;
    return 404;
}

location / {
    try_files $uri /index.html;
    include /etc/nginx/sbs/headers.inc;
    add_header Cache-Control "no-cache";
}
