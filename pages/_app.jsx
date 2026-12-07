import App from "next/app";
import Head from "next/head";
import "../styles/globals.css";
function RestaurantApp({ Component, pageProps }) {
  return (
    <>
      <Head>
        <title>RestaurantOS · Restaurant management</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <Component {...pageProps} />
    </>
  );
}
RestaurantApp.getInitialProps = async (ctx) => App.getInitialProps(ctx);
export default RestaurantApp;
