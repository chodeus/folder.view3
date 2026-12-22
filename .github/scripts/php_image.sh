#!/usr/bin/env bash
# php_image.sh <PHP version>: pulls Docker's official PHP image and prints the name it came under.
# From its AWS copy, else Google's: each refuses GitHub's shared runners at times, and Docker Hub locks them out
set -euo pipefail

for registry in public.ecr.aws/docker/library mirror.gcr.io/library; do
	image="$registry/php:$1-cli"
	if docker pull -q "$image" >&2; then
		echo "$image"
		exit 0
	fi
	echo "::warning::$image could not be pulled" >&2
done
echo "::error::No registry gave PHP $1" >&2
exit 1
