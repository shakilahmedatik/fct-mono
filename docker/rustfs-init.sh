#!/bin/sh
# Creates the audio bucket and makes its access policy explicit.
#
# WHY A POLICY AT ALL, WHEN A BUCKET IS PRIVATE BY DEFAULT
#
# RustFS/MinIO already denies anonymous requests, so "do nothing" is private.
# That is not the same as *knowing* it is private: an operator who later adds a
# blanket `Principal: {"AWS": ["*"]}` rule — or any change made out of band —
# turns every user's briefing into a permanently public object at a guessable
# key (`audio/{digestId}.mp3`). So the policy is written down here, in the
# repository, with the narrowest grants the worker actually needs:
#
#   * granted to the bucket OWNER (its canonical id, read back from the S3 API)
#     — never to "*", which in S3 includes the anonymous principal;
#   * limited to the `audio/` prefix for object access;
#   * no public read, no anonymous access, no ACL grant of any kind.
#
# Audio objects are delivered to recipients as presigned links
# (apps/worker/src/audio/storage/presign.ts), so no public grant is required:
# a leaked link stops working when it expires.
#
# Transport encryption is deliberately NOT denied here: both compose files talk
# to RustFS over plain HTTP inside the private container network, so a
# `aws:SecureTransport = false` deny would break every upload. Enforcing TLS is
# a deployment-level decision (terminate TLS at the object-store ingress), and
# is noted as such rather than silently assumed.

set -eu

ENDPOINT="${RUSTFS_ENDPOINT:-http://rustfs:9000}"
BUCKET="${STORAGE_BUCKET:-first-cup-tech-audio}"

echo "Waiting for the object store at ${ENDPOINT}..."
i=0
until aws --endpoint-url "${ENDPOINT}" s3 mb "s3://${BUCKET}" --no-cli-pager >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "ERROR: could not reach the object store at ${ENDPOINT}" >&2
    exit 1
  fi
  sleep 2
done
echo "Bucket ${BUCKET} exists."

# The owner canonical id. Granting to it instead of "*" is what keeps anonymous
# access denied: in S3, a wildcard principal covers unauthenticated requests.
OWNER="$(aws --endpoint-url "${ENDPOINT}" s3api get-bucket-acl --bucket "${BUCKET}" --no-cli-pager --query 'Owner.ID' --output text)"

if [ -z "${OWNER}" ] || [ "${OWNER}" = "None" ]; then
  echo "ERROR: could not read the owner of s3://${BUCKET}; refusing to guess a grant." >&2
  exit 1
fi

# The policy is written with '@' standing in for the double quote, because this
# script is also used as a compose `entrypoint` string and a bare double quote
# would terminate that string. `tr` turns it back into real JSON.
# shellcheck disable=SC2016
POLICY_TEMPLATE='{@Version@:@2012-10-17@,@Statement@:[
  {@Sid@:@WorkerBucketMetadata@,@Effect@:@Allow@,@Principal@:{@AWS@:[@${OWNER}@]},@Action@:[@s3:GetBucketLocation@,@s3:ListBucket@],@Resource@:[@arn:aws:s3:::${BUCKET}@]},
  {@Sid@:@WorkerAudioObjects@,@Effect@:@Allow@,@Principal@:{@AWS@:[@${OWNER}@]},@Action@:[@s3:GetObject@,@s3:PutObject@,@s3:DeleteObject@],@Resource@:[@arn:aws:s3:::${BUCKET}/audio/*@]}
]}'

# The placeholders are expanded here rather than inside the single quotes above.
printf '%s' "${POLICY_TEMPLATE}" \
  | tr -d '\n' \
  | tr '@' '\042' \
  | awk -v owner="${OWNER}" -v bucket="${BUCKET}" '
      {
        gsub(/\$\{OWNER\}/, owner);
        gsub(/\$\{BUCKET\}/, bucket);
        print
      }
    ' > /tmp/bucket-policy.json

aws --endpoint-url "${ENDPOINT}" s3api put-bucket-policy \
  --bucket "${BUCKET}" \
  --policy file:///tmp/bucket-policy.json \
  --no-cli-pager

echo "Bucket ${BUCKET} ready: private, owner-only, scoped to audio/."