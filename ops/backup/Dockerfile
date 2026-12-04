# Backup job image (plan §27.4): run daily as a Railway cron service with `sh /ops/backup.sh`.
# PostgreSQL 17 client tools, age for encryption, the AWS CLI for the S3-compatible private bucket.
FROM postgres:17
RUN apt-get update \
 && apt-get install -y --no-install-recommends age awscli ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY backup.sh manifest.sql /ops/
RUN chmod 0555 /ops/backup.sh
USER postgres
WORKDIR /tmp
ENV BACKUP_OUT_DIR=/tmp/backups
CMD ["sh", "/ops/backup.sh"]
