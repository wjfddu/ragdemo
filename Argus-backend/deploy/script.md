

系统账号 wjf admin123


minio server D:\MinIO-Data --console-address ":9001"
minio 账号
accessKey: minioadmin
secretKey: minioadmin




docker run -d --name elasticsearch `
-p 9200:9200 -p 9300:9300 `
-e discovery.type=single-node `
-e ES_JAVA_OPTS="-Xms512m -Xmx512m" `
-e xpack.security.enabled=false `
-e xpack.security.http.ssl.enabled=false `
elastic/elasticsearch:8.17.0


# 安装 IK 分词器
docker exec -it elasticsearch  
bin/elasticsearch-plugin install https://get.infini.cloud/elasticsearch/analysis-ik/8.17.0
docker restart elasticsearch