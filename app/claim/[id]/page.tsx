import { ClaimPayment } from "./ClaimPayment";

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  return <ClaimPayment balanceId={(await params).id} />;
}
