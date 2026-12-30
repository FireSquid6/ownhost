import { Suspense } from 'react'
import Link from 'next/link'
import { connection } from 'next/server'
import '@fontsource/jersey-10/latin-400.css'
import { paidPlanOpen } from '../lib/billing'
import { getRelease, releasesUrl } from '../lib/releases'
import { Downloads } from './Downloads'
import { Laptop } from './Laptop'
import './home.css'

function Pixel({ name }: { name: string }) {
  return (
    <svg className="pixel" aria-hidden="true" shapeRendering="crispEdges">
      <use href={`/pixels.svg#${name}`} />
    </svg>
  )
}

function ConnectionDiagram() {
  return (
    <section id="how">
      <h2>Host your worlds on a spare laptop. We’ll connect it.</h2>
      <div
        className="route"
        role="img"
        aria-label="Your laptop connects out to the Ownhost relay. Friends join the relay over the internet. It forwards game traffic back to your laptop."
      >
        <div>
          <Pixel name="laptop" />
          <strong>Your laptop</strong>
          <small>Runs your world</small>
        </div>
        <span className="wire outbound">Connects out</span>
        <div>
          <Pixel name="relay" />
          <strong>Ownhost relay</strong>
          <small>One public address</small>
        </div>
        <span className="wire inbound">Join online</span>
        <div>
          <Pixel name="friends" />
          <strong>Your friends</strong>
          <small>Play in Minecraft</small>
        </div>
      </div>
      <p>
        Start your server, link it to Ownhost, and send your friends an address like{' '}
        <code>mossy-hill.free.ownhost.dev</code>. They paste it into Minecraft’s Multiplayer menu and join.
      </p>
      <p>
        Our relay passes the game traffic back to your laptop. Your world files stay at home, your dashboard
        stays private, and you never have to open your router settings.
      </p>
    </section>
  )
}

function Features() {
  return (
    <section>
      <h2>More playing, less setup.</h2>
      <div className="features">
        <div>
          <Pixel name="heart" />
          <h3>Run it from your browser</h3>
          <p>
            After a short terminal setup, start and stop worlds, check player counts, and change settings in
            your browser. Ownhost installs Java for you.
          </p>
        </div>
        <div>
          <Pixel name="pick" />
          <h3>Play your way</h3>
          <p>
            Start with classic Vanilla, try Paper or Fabric, or pick a modpack from Modrinth. Keep a separate
            server for each group of friends.
          </p>
        </div>
        <div>
          <Pixel name="chest" />
          <h3>Keep your builds safe</h3>
          <p>
            Schedule automatic backups and restore an earlier copy of your world. A creeper in the treasure
            room doesn’t have to ruin your week.
          </p>
        </div>
      </div>
    </section>
  )
}

function Plans() {
  const open = paidPlanOpen()
  return (
    <section id="plans">
      <h2>Choose how friends connect.</h2>
      <p>
        Hosting on your computer is free. To play over the internet, use our relay (also called a proxy). You
        can share one server without paying a cent.
      </p>
      <div className="plans">
        <article>
          <h3>Free</h3>
          <p className="price">
            $0 <small>/ month</small>
          </p>
          <p>Share one server at a time with a randomly assigned address.</p>
          <code>mossy-hill.free.ownhost.dev</code>
          <Link href="/account">Get a free address →</Link>
          <small>You can switch which server you share once a week.</small>
        </article>
        <article>
          <h3>Paid{!open && <small> · Coming soon</small>}</h3>
          <p className="price">
            $5 <small>USD / month</small>
          </p>
          <p>Share as many servers as you like and choose your own names.</p>
          <code>survival.jamie.ownhost.dev</code>
          {open ? (
            <Link href="/account">Choose Paid →</Link>
          ) : (
            <a href="/docs/managed-relay/">Compare plans →</a>
          )}
          <small>US billing addresses only. Applicable tax may apply.</small>
        </article>
      </div>
      <small>
        Highly technical? <a href="/docs/proxy/">Host your own proxy.</a>
      </small>
    </section>
  )
}

async function ReleaseDownloads() {
  return <Downloads release={await getRelease()} url={releasesUrl} />
}

function Questions() {
  return (
    <section className="questions">
      <h2>Before you start</h2>
      <details>
        <summary>Does the laptop need to stay on?</summary>
        <p>
          Yes. Keep the computer awake and connected to the internet, with Ownhost and the Minecraft server
          running. You can close the dashboard.
        </p>
      </details>
      <details>
        <summary>Can I use an old laptop?</summary>
        <p>
          Yes, if it runs a supported operating system and has enough memory for the world you want to play.
          Try a small Vanilla world first. Large modpacks usually need more memory.
        </p>
      </details>
      <details>
        <summary>Do my friends need Ownhost?</summary>
        <p>
          No. Only the host installs Ownhost. Friends need Minecraft: Java Edition and, for modded worlds, the
          matching mods.
        </p>
      </details>
      <details>
        <summary>What if my internet provider blocks incoming connections?</summary>
        <p>
          The laptop makes the connection out to our relay, so you don’t need a public IP address at home.
          This also works behind CGNAT, where several homes share one public IP.
        </p>
      </details>
      <details>
        <summary>Can I bring an existing world?</summary>
        <p>
          Yes. Keep a backup of the original, stop the server, and use the dashboard’s Files tab to transfer
          your Java world. Match the game version and mods before starting it.
        </p>
      </details>
      <details>
        <summary>Do I need a subscription?</summary>
        <p>
          No. Run as many worlds as your computer can handle. The free relay lets friends join one of them
          over the internet. You don’t need a relay at all to play on the same computer.
        </p>
      </details>
      <details>
        <summary>Does it work with Bedrock Edition?</summary>
        <p>No. Ownhost and its relay currently support Minecraft: Java Edition only.</p>
      </details>
    </section>
  )
}

export default async function Home() {
  await connection()
  return (
    <div className="home">
      <section className="hero">
        <div>
          <div className="edition">
            <Pixel name="grass" /> Minecraft: Java Edition
          </div>
          <h1>
            Self-host with <span>no port forwarding.</span>
          </h1>
          <p>
            Run a Minecraft server on a computer you already own. Give friends an address, keep your worlds at
            home, and leave the router alone.
          </p>
          <div className="links">
            <a className="install-link" href="#install">
              Install Ownhost ↓
            </a>
            <a href="#how">How it works</a>
          </div>
        </div>
        <Laptop />
      </section>
      <ConnectionDiagram />
      <Features />
      <Plans />
      <section id="install">
        <h2>Give that old laptop a second life.</h2>
        <Suspense fallback={<a href="/docs/install/">Open the installation guide →</a>}>
          <ReleaseDownloads />
        </Suspense>
        <small>
          Try a new world first. Before using a world you care about,{' '}
          <a href="/docs/backups/">test restoring a backup</a>.
        </small>
      </section>
      <Questions />
    </div>
  )
}
