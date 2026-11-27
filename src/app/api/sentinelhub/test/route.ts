
// export async function GET() {
//   return Response.json({
//     success: true,
//     message: "Sentinel Hub API route is working!"
//   });
// }

// export const runtime = "nodejs";

export async function GET() {
  try {
    const clientId = process.env.SENTINELHUB_CLIENT_ID;
    const clientSecret = process.env.SENTINELHUB_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
      return Response.json(
        {
          success: false,
          message: "Credentials missing. Check .env.local",
        },
        { status: 500 }
      );
    }

    const response = await fetch(
      "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: clientId,
          client_secret: clientSecret,
        }),
        cache: "no-store",
      }
    );

    if (!response.ok) {
      return Response.json(
        {
          success: false,
          message: "Authentication failed",
          status: response.status,
          details: await response.text(),
        },
        { status: response.status }
      );
    }

    const data = await response.json();

    return Response.json({
      success: true,
      message: "Sentinel Hub authentication successful!",
      tokenReceived: Boolean(data.access_token),
      expiresIn: data.expires_in,
    });

  } catch (error) {
    return Response.json(
      {
        success: false,
        message: "Connection error",
        details:
          error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
