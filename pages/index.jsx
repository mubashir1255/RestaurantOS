export default function Home() {
  return null;
}
export async function getServerSideProps() {
  return { redirect: { destination: "/admin/dashboard", permanent: false } };
}
