# The Meridian API on Vercel (see vercel.json). Build context: this folder.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Meridian.Api.csproj ./
RUN dotnet restore
COPY . .
RUN dotnet publish -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# Vercel sends traffic to port 80. Its proxy sets X-Forwarded-For itself (it can't be
# spoofed), so rate limits can count each visitor's real address.
ENV ASPNETCORE_HTTP_PORTS=80 \
    ASPNETCORE_FORWARDEDHEADERS_ENABLED=true \
    DOTNET_EnableDiagnostics=0
ENTRYPOINT ["dotnet", "Meridian.Api.dll"]
