import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { SubscriptionLogo } from "../src/features/subscriptions/SubscriptionLogo";

it.each([
  ["NETFLIX – Família", "netflix"],
  ["GAMEPASS", "xbox"],
  ["PC Game-Pass Ultimate", "xbox"],
  ["INTERNET -CLARO MARCELO", "claro"],
  ["Spotify Premium", "spotify"],
  ["Disney+ Anual", "disney-plus"],
  ["Amazon Prime", "prime-video"],
  ["YouTube Music Premium", "youtube-music"],
  ["YouTube Premium", "youtube"],
  ["HBO Max", "hbo-max"],
  ["PS Plus Extra", "playstation"],
  ["Internet VIVO Fibra", "vivo"],
])("identifica a marca de %s", (name, brand) => {
  const { container } = render(<SubscriptionLogo name={name} />);
  const image = container.querySelector("img");
  expect(image).toHaveAttribute("src", `${import.meta.env.BASE_URL}subscription-logos/${brand}.svg`);
  expect(image).toHaveAttribute("alt", "");
});

it.each(["Internet do condomínio", "NETFLIXADO", "Suplemento Max Power", "Água Viva"])(
  "preserva o ícone padrão para %s",
  name => {
    const { container } = render(<SubscriptionLogo name={name} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).toBeInTheDocument();
  },
);

it("usa o ícone padrão se a imagem falhar e tenta novamente ao mudar de marca", () => {
  const { container, rerender } = render(<SubscriptionLogo name="Netflix" />);
  fireEvent.error(container.querySelector("img"));
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("svg")).toBeInTheDocument();

  rerender(<SubscriptionLogo name="Game Pass" />);
  expect(container.querySelector("img")).toHaveAttribute("src", expect.stringMatching(/xbox\.svg$/));
});
