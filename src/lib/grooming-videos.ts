export const groomingVideos = [
  {
    slug: "happy-tail",
    title: "Happy Tail",
    description: "A little bath-time story, a wagging tail and a happy finish inside Penny's private mobile pet spa.",
    details: "Watch a bath and styling visit through the eyes of a dog determined to play it cool, until a happy tail gives everything away.",
    duration: "PT14S",
    seconds: 14,
    file: "/videos/happy-tail.mp4",
    thumbnail: "/videos/happy-tail.jpg",
    alt: "A freshly groomed dog smiles on Penny's lavender grooming table",
    serviceHref: "/services/bath-coat-care",
    serviceLabel: "Explore Bath & Coat Care",
  },
  {
    slug: "first-spa-day",
    title: "My First Spa Day",
    description: "A rescue dog's first spa visit, from shy beginnings to receiving gentle care and becoming comfortable with Penny.",
    details: "This film follows a little rescue dog during her first grooming experience after finding her family. Penny takes her time during the bath and grooming, with a reassuring touch and time to build trust.",
    duration: "PT37S",
    seconds: 37,
    file: "/videos/first-spa-day.mp4",
    thumbnail: "/videos/first-spa-day.jpg",
    alt: "A small white dog after her first grooming visit",
    serviceHref: "/services/full-groom",
    serviceLabel: "Explore Full Grooming",
  },
  {
    slug: "senior-dog-spa",
    title: "Twelve Years Young",
    description: "A senior dog's spa appointment with coat care, breaks and a patient approach to nail trimming.",
    details: "At twelve years old, this dog has her own opinions about nail trims. Watch Penny pace her coat care and nail trimming with patience, finishing the visit with a freshly groomed coat.",
    duration: "PT39S",
    seconds: 39,
    file: "/videos/senior-dog-spa.mp4",
    thumbnail: "/videos/senior-dog-spa.jpg",
    alt: "A senior dog after her coat care appointment",
    serviceHref: "/services/specialty-care",
    serviceLabel: "Explore Gentle Specialty Care",
  },
] as const;

export type GroomingVideo = (typeof groomingVideos)[number];

export const groomingVideoPath = (slug: string) => `/gallery/videos/${slug}`;

export function getGroomingVideo(slug: string) {
  return groomingVideos.find((video) => video.slug === slug);
}
