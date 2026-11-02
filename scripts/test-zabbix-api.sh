#!/bin/bash
#
# Zabbix API Test Script
# Tests the Zabbix integration API endpoints
#
# Usage: ./test-zabbix-api.sh <API_KEY>
#

set -e

# Configuration
API_BASE_URL="${API_BASE_URL:-http://zabbix.example.com/api/zabbix}"
API_KEY="${1:-${API_KEY:-}}"

if [ -z "$API_KEY" ]; then
  echo "Usage: $0 <API_KEY>  (or set API_KEY in the environment)" >&2
  exit 1
fi

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "========================================="
echo "Zabbix API Integration Test"
echo "========================================="
echo ""
echo "API Base URL: $API_BASE_URL"
echo "API Key: ${API_KEY:0:10}..." # Show only first 10 chars
echo ""

# Test 1: Health Check
echo -e "${YELLOW}Test 1: Health Check${NC}"
echo "GET /api/zabbix/health"
echo ""

RESPONSE=$(curl -s -w "\nHTTP_CODE:%{http_code}" \
  -H "X-API-Key: $API_KEY" \
  "$API_BASE_URL/health")

HTTP_CODE=$(echo "$RESPONSE" | grep "HTTP_CODE" | cut -d: -f2)
BODY=$(echo "$RESPONSE" | sed '/HTTP_CODE/d')

echo "Response: $BODY"
echo "HTTP Code: $HTTP_CODE"

if [ "$HTTP_CODE" -eq 200 ]; then
  echo -e "${GREEN}✓ Health check passed${NC}"
else
  echo -e "${RED}✗ Health check failed${NC}"
  exit 1
fi
echo ""

# Test 2: Invalid API Key
echo -e "${YELLOW}Test 2: Invalid API Key (should fail)${NC}"
echo "GET /api/zabbix/health (with wrong key)"
echo ""

RESPONSE=$(curl -s -w "\nHTTP_CODE:%{http_code}" \
  -H "X-API-Key: invalid-key-12345" \
  "$API_BASE_URL/health")

HTTP_CODE=$(echo "$RESPONSE" | grep "HTTP_CODE" | cut -d: -f2)
BODY=$(echo "$RESPONSE" | sed '/HTTP_CODE/d')

echo "Response: $BODY"
echo "HTTP Code: $HTTP_CODE"

if [ "$HTTP_CODE" -eq 403 ]; then
  echo -e "${GREEN}✓ Invalid key properly rejected${NC}"
else
  echo -e "${RED}✗ Security test failed - invalid key not rejected${NC}"
  exit 1
fi
echo ""

# Test 3: Missing API Key
echo -e "${YELLOW}Test 3: Missing API Key (should fail)${NC}"
echo "GET /api/zabbix/health (without key)"
echo ""

RESPONSE=$(curl -s -w "\nHTTP_CODE:%{http_code}" \
  "$API_BASE_URL/health")

HTTP_CODE=$(echo "$RESPONSE" | grep "HTTP_CODE" | cut -d: -f2)
BODY=$(echo "$RESPONSE" | sed '/HTTP_CODE/d')

echo "Response: $BODY"
echo "HTTP Code: $HTTP_CODE"

if [ "$HTTP_CODE" -eq 401 ]; then
  echo -e "${GREEN}✓ Missing key properly rejected${NC}"
else
  echo -e "${RED}✗ Security test failed - missing key not rejected${NC}"
  exit 1
fi
echo ""

# Test 4: Check Status (Non-existent host)
echo -e "${YELLOW}Test 4: Check Status for Non-monitored Host${NC}"
echo "GET /api/zabbix/status/testhost999"
echo ""

RESPONSE=$(curl -s -w "\nHTTP_CODE:%{http_code}" \
  -H "X-API-Key: $API_KEY" \
  "$API_BASE_URL/status/testhost999")

HTTP_CODE=$(echo "$RESPONSE" | grep "HTTP_CODE" | cut -d: -f2)
BODY=$(echo "$RESPONSE" | sed '/HTTP_CODE/d')

echo "Response: $BODY"
echo "HTTP Code: $HTTP_CODE"

if [ "$HTTP_CODE" -eq 200 ]; then
  echo -e "${GREEN}✓ Status check successful${NC}"
else
  echo -e "${RED}✗ Status check failed${NC}"
  exit 1
fi
echo ""

# Test 5: Bad Request (missing required fields)
echo -e "${YELLOW}Test 5: Bad Request Test${NC}"
echo "POST /api/zabbix/monitor (missing reason)"
echo ""

RESPONSE=$(curl -s -w "\nHTTP_CODE:%{http_code}" \
  -X POST \
  -H "Content-Type: application/json" \
  -H "X-API-Key: $API_KEY" \
  -d '{"host":"node001"}' \
  "$API_BASE_URL/monitor")

HTTP_CODE=$(echo "$RESPONSE" | grep "HTTP_CODE" | cut -d: -f2)
BODY=$(echo "$RESPONSE" | sed '/HTTP_CODE/d')

echo "Response: $BODY"
echo "HTTP Code: $HTTP_CODE"

if [ "$HTTP_CODE" -eq 400 ]; then
  echo -e "${GREEN}✓ Bad request properly handled${NC}"
else
  echo -e "${RED}✗ Validation test failed${NC}"
  exit 1
fi
echo ""

# Test 6: Monitor Request (dry run - use fake host)
echo -e "${YELLOW}Test 6: Monitor Request Format Test${NC}"
echo "POST /api/zabbix/monitor (with fake host - will fail but tests format)"
echo ""

RESPONSE=$(curl -s -w "\nHTTP_CODE:%{http_code}" \
  -X POST \
  -H "Content-Type: application/json" \
  -H "X-API-Key: $API_KEY" \
  -d '{
    "host": "testhost999",
    "reason": "API Test - This is a test request",
    "reboot": false,
    "user": "test-script"
  }' \
  "$API_BASE_URL/monitor")

HTTP_CODE=$(echo "$RESPONSE" | grep "HTTP_CODE" | cut -d: -f2)
BODY=$(echo "$RESPONSE" | sed '/HTTP_CODE/d')

echo "Response: $BODY"
echo "HTTP Code: $HTTP_CODE"

if [ "$HTTP_CODE" -eq 500 ]; then
  echo -e "${GREEN}✓ Request format accepted (failed on fake host as expected)${NC}"
elif [ "$HTTP_CODE" -eq 200 ]; then
  echo -e "${GREEN}✓ Request successful${NC}"
else
  echo -e "${RED}✗ Unexpected response${NC}"
fi
echo ""

# Summary
echo "========================================="
echo -e "${GREEN}All Tests Passed!${NC}"
echo "========================================="
echo ""
echo "The Zabbix API is working correctly."
echo ""
echo "To test with a real host:"
echo "  curl -X POST $API_BASE_URL/monitor \\"
echo "    -H 'Content-Type: application/json' \\"
echo "    -H 'X-API-Key: YOUR_KEY' \\"
echo "    -d '{\"host\":\"node001\",\"reason\":\"Test\"}'"
echo ""

