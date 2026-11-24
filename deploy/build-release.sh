#!/usr/bin/env bash
# Полная сборка поставки для Linux-сервера.
#
#   ./deploy/build-release.sh                 собрать образы и проверить конфигурацию
#   ./deploy/build-release.sh --save          ещё и сохранить образы в dist/ (офлайн-сервер)
#   ./deploy/build-release.sh --tag=v1.0.0    свой тег вместо короткого SHA
#
# Требует docker 24+ с плагином compose v2 и заполненные переменные
# из deploy/prod.env.example (POSTGRES_PASSWORD, RS_SECRET_KEY, RS_PUBLIC_HOST).
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"

compose_file=docker-compose.prod.yml
if git rev-parse --short HEAD >/dev/null 2>&1; then
    tag=$(git rev-parse --short HEAD)
elif [[ -f VERSION ]]; then
    tag=$(head -n 1 VERSION)
else
    tag=local
fi
save=0

while (($#)); do
    case $1 in
    --save) save=1 ;;
    --tag=?*) tag=${1#*=} ;;
    -h | --help)
        sed -n '2,9p' "${BASH_SOURCE[0]}"
        exit 0
        ;;
    *)
        echo "Неизвестный аргумент: $1" >&2
        exit 2
        ;;
    esac
    shift
done

die() {
    printf 'Ошибка: %s\n' "$*" >&2
    exit 1
}
step() { printf '\n== %s\n' "$*"; }

command -v docker >/dev/null || die "не найден docker"
docker compose version >/dev/null 2>&1 || die "не найден docker compose v2"
[[ -f $compose_file ]] || die "нет $compose_file — запускайте из корня поставки"

for name in POSTGRES_PASSWORD RS_SECRET_KEY RS_PUBLIC_HOST; do
    [[ -n ${!name:-} ]] || die "не задана $name (см. deploy/prod.env.example)"
done
[[ ${RS_SECRET_KEY} == dev-secret-change-me ]] && die "RS_SECRET_KEY нельзя оставлять по умолчанию"

step "Проверка конфигурации compose"
docker compose -f "$compose_file" config --quiet

step "Сборка образов"
docker compose -f "$compose_file" build

step "Проверка Caddyfile"
out=$(docker compose -f "$compose_file" run --rm --no-deps edge \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1) || {
    printf '%s\n' "$out"
    die "caddy validate не прошёл"
}
grep -q 'Valid configuration' <<<"$out" || die "caddy не подтвердил конфигурацию"
if grep -q 'No files matching import glob pattern' <<<"$out"; then
    die "Caddy предупреждает о пустом каталоге киосков"
fi
printf '%s\n' "$out" | tail -n 3

step "Метки образов"
mkdir -p dist
for service in api backup edge; do
    image=$(docker compose -f "$compose_file" images -q "$service" 2>/dev/null | head -n 1 || true)
    if [[ -z $image ]]; then
        image=$(docker image inspect "regsys-prod-$service" -f '{{.Id}}' 2>/dev/null || true)
    fi
    [[ -n $image ]] || die "не найден образ сервиса $service"
    docker tag "$image" "regsys/$service:$tag"
    size=$(docker image inspect "regsys/$service:$tag" -f '{{.Size}}')
    printf '  regsys/%s:%s  %s МБ\n' "$service" "$tag" \
        "$(awk -v s="$size" 'BEGIN { printf "%.1f", s / 1048576 }')"
done

{
    printf 'commit: %s\n' "$(git rev-parse HEAD 2>/dev/null || echo unknown)"
    printf 'tag: %s\n' "$tag"
    printf 'built: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf 'host: %s\n' "$(uname -srm)"
    docker compose -f "$compose_file" images
} >"dist/build-info-$tag.txt"
printf '\nСведения о сборке: dist/build-info-%s.txt\n' "$tag"

if ((save)); then
    step "Сохранение образов"
    archive="dist/regsys-images-$tag.tar.gz"
    docker save "regsys/api:$tag" "regsys/backup:$tag" "regsys/edge:$tag" | gzip -1 >"$archive"
    sha256sum "$archive" | tee "dist/$(basename "$archive").sha256"
    printf 'Архив: %s\n' "$archive"
fi

cat <<EOF

Готово. Дальше:
  set -a; . ./.env.prod; set +a
  docker compose -f docker-compose.prod.yml up -d --wait db
  docker compose -f docker-compose.prod.yml run --rm --no-deps api python -m app.cli migrate
  docker compose -f docker-compose.prod.yml up -d
Полная инструкция: deploy/SERVER-INSTALL.md
EOF
