
import { useState, useEffect } from "react";
import "./App.css";

const API_BASE = "https://ai-creative-platform-ya5u.onrender.com";
const OWNER_ID = 1;

function App() {
  const [activePage, setActivePage] = useState("Dashboard");
  const [prompt, setPrompt] = useState("");
  const [projectId, setProjectId] = useState("2");
  const [imageUrl, setImageUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [assets, setAssets] = useState([]);

  const [projects, setProjects] = useState([]);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDescription, setNewProjectDescription] = useState("");
  const [projectLoading, setProjectLoading] = useState(false);
  const [projectMessage, setProjectMessage] = useState("");

  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");

  const [referenceFile, setReferenceFile] = useState(null);
  const [referencePreview, setReferencePreview] = useState("");
  const [generationMode, setGenerationMode] = useState("text");
  const [generatedImages, setGeneratedImages] = useState([]);

  const [reviewComments, setReviewComments] = useState({});
  const [reviewLoadingId, setReviewLoadingId] = useState(null);
  const [reviewMessage, setReviewMessage] = useState("");

  const [revisionPrompts, setRevisionPrompts] = useState({});
  const [revisionLoadingId, setRevisionLoadingId] = useState(null);
  const [revisionMessage, setRevisionMessage] = useState("");
  const [versionHistory, setVersionHistory] = useState({});
  const [historyLoadingId, setHistoryLoadingId] = useState(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState(null);

  // ADMIN DASHBOARD STATE
  const [adminData, setAdminData] = useState(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState("");

  const navigation = [
    { name: "Dashboard", icon: "⌂" },
    { name: "AI Generator", icon: "✧" },
    { name: "My Projects", icon: "▣" },
    { name: "Gallery", icon: "▦" },
    { name: "Admin Dashboard", icon: "◈" },
  ];

  // LOAD PROJECTS
  async function loadProjects() {
    try {
      const response = await fetch(
        `${API_BASE}/api/projects?owner_id=${OWNER_ID}`
      );

      if (!response.ok) {
        throw new Error("Unable to load projects.");
      }

      const data = await response.json();

      const projectsWithCounts = await Promise.all(
        data.map(async (project) => {
          try {
            const assetResponse = await fetch(
              `${API_BASE}/api/projects/${project.id}/assets`
            );

            if (!assetResponse.ok) {
              return { ...project, assetCount: 0 };
            }

            const projectAssets = await assetResponse.json();

            return {
              ...project,
              assetCount: projectAssets.length,
            };
          } catch {
            return { ...project, assetCount: 0 };
          }
        })
      );

      setProjects(projectsWithCounts);
      setProjectMessage("");
    } catch (error) {
      console.error("Project loading error:", error);
      setProjectMessage(error.message);
    }
  }

  // LOAD SAVED ASSETS
  async function loadAssets(selectedId = projectId) {
    if (!selectedId) {
      setAssets([]);
      return [];
    }

    try {
      const response = await fetch(
        `${API_BASE}/api/projects/${selectedId}/assets`
      );

      if (!response.ok) {
        throw new Error("Unable to load saved images.");
      }

      const data = await response.json();

      const savedAssets = data.map((asset) => ({
        ...asset,
        url: `${API_BASE}${asset.file_path}`,
        prompt: asset.prompt || asset.filename,
      }));

      setAssets(savedAssets);
      return savedAssets;
    } catch (error) {
      console.error("Gallery loading error:", error);
      setMessage(error.message);
      return [];
    }
  }

  // LOAD ADMIN DASHBOARD DATA
  async function loadAdminDashboard() {
    setAdminLoading(true);
    setAdminError("");

    try {
      const response = await fetch(
        `${API_BASE}/api/admin/dashboard`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Unable to load admin dashboard."
        );
      }

      setAdminData(data);
    } catch (error) {
      console.error("Admin dashboard error:", error);
      setAdminError(error.message);
    } finally {
      setAdminLoading(false);
    }
  }

  // INITIAL DATA
  useEffect(() => {
    loadProjects();
  }, []);

  useEffect(() => {
    loadAssets(projectId);
    setImageUrl("");
    setGeneratedImages([]);
    setVersionHistory({});
    setExpandedHistoryId(null);
  }, [projectId]);

  // LOAD ADMIN DATA WHEN OPENED
  useEffect(() => {
    if (activePage === "Admin Dashboard") {
      loadAdminDashboard();
    }
  }, [activePage]);

  // CREATE PROJECT
  async function createProject(event) {
    event.preventDefault();

    if (!newProjectName.trim()) {
      setProjectMessage("Please enter a project name.");
      return;
    }

    setProjectLoading(true);
    setProjectMessage("Creating your project...");

    try {
      const response = await fetch(
        `${API_BASE}/api/projects?owner_id=${OWNER_ID}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: newProjectName.trim(),
            description: newProjectDescription.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Unable to create project.");
      }

      setNewProjectName("");
      setNewProjectDescription("");

      await loadProjects();

      setProjectId(String(data.id));
      setAssets([]);
      setImageUrl("");

      setProjectMessage(
        `Project "${data.name}" created successfully!`
      );
    } catch (error) {
      setProjectMessage(error.message);
    } finally {
      setProjectLoading(false);
    }
  }

  // SELECT REFERENCE IMAGE
  function handleReferenceChange(event) {
    const file = event.target.files?.[0];

    if (!file) return;

    const allowedTypes = [
      "image/png",
      "image/jpeg",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.type)) {
      setMessage("Please select a PNG, JPG or WEBP image.");
      event.target.value = "";
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setMessage("Reference image must be smaller than 10 MB.");
      event.target.value = "";
      return;
    }

    if (referencePreview) {
      URL.revokeObjectURL(referencePreview);
    }

    setReferenceFile(file);
    setReferencePreview(URL.createObjectURL(file));
    setMessage("Reference image selected successfully.");
  }

  // CLEAR REFERENCE
  function clearReference() {
    if (referencePreview) {
      URL.revokeObjectURL(referencePreview);
    }

    setReferenceFile(null);
    setReferencePreview("");
  }

  // POLL GENERATION JOB
  async function waitForJob(jobId) {
    for (let attempt = 0; attempt < 120; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));

      const response = await fetch(
        `${API_BASE}/api/jobs/${jobId}`
      );

      if (!response.ok) {
        throw new Error("Unable to check generation status.");
      }

      const job = await response.json();

      if (job.status === "completed") {
        return job;
      }

      if (job.status === "failed") {
        throw new Error(
          job.error_message || "Image generation failed."
        );
      }

      setMessage(
        `Generating your images... (${attempt + 1}/120)`
      );
    }

    throw new Error("Generation is taking longer than expected.");
  }

  // GENERATE IMAGES
  async function generateImage() {
    if (!prompt.trim()) {
      setMessage("Please enter an image description.");
      return;
    }

    if (!projectId) {
      setMessage("Please select a project first.");
      return;
    }

    if (generationMode === "reference" && !referenceFile) {
      setMessage("Please upload a reference image first.");
      return;
    }

    setLoading(true);
    setMessage("Preparing your generation request...");
    setImageUrl("");
    setGeneratedImages([]);

    try {
      let response;

      if (generationMode === "reference") {
        const formData = new FormData();
        formData.append("prompt", prompt);
        formData.append("file", referenceFile);

        response = await fetch(
          `${API_BASE}/api/projects/${projectId}/generate-with-reference`,
          {
            method: "POST",
            body: formData,
          }
        );
      } else {
        response = await fetch(
          `${API_BASE}/api/projects/${projectId}/generate`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ prompt }),
          }
        );
      }

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Could not start image generation."
        );
      }

      setMessage("Your generation job has started...");

      const completedJob = await waitForJob(data.job_id);

      const savedAssets = await loadAssets(projectId);
      await loadProjects();

      const variations = savedAssets
        .filter(
          (asset) =>
            asset.prompt === prompt &&
            asset.file_path.startsWith("/generated/")
        )
        .slice(0, 3);

      setGeneratedImages(variations);

      const resultUrl = completedJob.result_path
        ? `${API_BASE}${completedJob.result_path}`
        : "";

      setImageUrl(resultUrl);

      setMessage(
        `${variations.length || 3} images generated successfully!`
      );
    } catch (error) {
      console.error("Generation error:", error);
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  // UPLOAD IMAGE TO GALLERY
  async function uploadAsset(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];

    if (!file) return;

    if (!projectId) {
      setUploadMessage("Please select a project first.");
      input.value = "";
      return;
    }

    const allowedTypes = [
      "image/png",
      "image/jpeg",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.type)) {
      setUploadMessage("Please select a PNG, JPG or WEBP image.");
      input.value = "";
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    setUploading(true);
    setUploadMessage("Uploading image...");

    try {
      const response = await fetch(
        `${API_BASE}/api/projects/${projectId}/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Image upload failed.");
      }

      await loadAssets(projectId);
      await loadProjects();

      setUploadMessage("Image uploaded successfully!");
    } catch (error) {
      console.error("Upload error:", error);
      setUploadMessage(error.message);
    } finally {
      setUploading(false);
      input.value = "";
    }
  }

  // REVIEW AND APPROVAL WORKFLOW
  async function handleReview(assetId, status) {
    const comment = reviewComments[assetId] || "";

    if (status === "revision" && !comment.trim()) {
      setReviewMessage(
        "Please enter a comment for the revision request."
      );
      return;
    }

    setReviewLoadingId(assetId);
    setReviewMessage("");

    try {
      const response = await fetch(
        `${API_BASE}/api/assets/${assetId}/review`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status,
            comment: comment.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Unable to update review."
        );
      }

      setAssets((previousAssets) =>
        previousAssets.map((asset) =>
          asset.id === assetId
            ? {
                ...asset,
                review_status: data.status,
                review_comment: data.comment,
              }
            : asset
        )
      );

      setReviewMessage(
        `Image #${assetId} updated: ${data.status}.`
      );
    } catch (error) {
      setReviewMessage(error.message);
    } finally {
      setReviewLoadingId(null);
    }
  }

  // REQUEST IMAGE REVISION
  async function handleRevision(assetId) {
    const revisionPrompt = revisionPrompts[assetId] || "";

    if (!revisionPrompt.trim()) {
      setRevisionMessage(
        "Please enter a description for your revision."
      );
      return;
    }

    setRevisionLoadingId(assetId);
    setRevisionMessage(
      `Preparing revision for image #${assetId}...`
    );

    try {
      const response = await fetch(
        `${API_BASE}/api/assets/${assetId}/revise`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            prompt: revisionPrompt.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Unable to start image revision."
        );
      }

      setRevisionMessage("Generating your revised image...");

      await waitForJob(data.job_id);

      await loadAssets(projectId);
      await loadProjects();

      const historyResponse = await fetch(
        `${API_BASE}/api/assets/${assetId}/versions`
      );

      if (!historyResponse.ok) {
        throw new Error("Revision created, but history could not load.");
      }

      const historyData = await historyResponse.json();

      const historyAssets = historyData.versions.map((asset) => ({
        ...asset,
        url: `${API_BASE}${asset.file_path}`,
      }));

      setVersionHistory((previous) => ({
        ...previous,
        [assetId]: historyAssets,
      }));

      setExpandedHistoryId(assetId);

      setRevisionPrompts((previous) => ({
        ...previous,
        [assetId]: "",
      }));

      setRevisionMessage(
        "Revision generated successfully! New version added to history."
      );
    } catch (error) {
      console.error("Revision error:", error);
      setRevisionMessage(error.message);
      await loadAssets(projectId);
    } finally {
      setRevisionLoadingId(null);
    }
  }

  // LOAD VERSION HISTORY
  async function handleVersionHistory(assetId) {
    if (expandedHistoryId === assetId) {
      setExpandedHistoryId(null);
      return;
    }

    setHistoryLoadingId(assetId);

    try {
      const response = await fetch(
        `${API_BASE}/api/assets/${assetId}/versions`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.detail || "Unable to load version history."
        );
      }

      const historyAssets = data.versions.map((asset) => ({
        ...asset,
        url: `${API_BASE}${asset.file_path}`,
      }));

      setVersionHistory((previous) => ({
        ...previous,
        [assetId]: historyAssets,
      }));

      setExpandedHistoryId(assetId);
    } catch (error) {
      setRevisionMessage(error.message);
    } finally {
      setHistoryLoadingId(null);
    }
  }

  // DOWNLOAD IMAGE
  async function downloadImage(
    url,
    filename = "creativa-ai-image.png"
  ) {
    try {
      const response = await fetch(url);

      if (!response.ok) {
        throw new Error("Image download failed.");
      }

      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = filename;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => {
        window.URL.revokeObjectURL(downloadUrl);
      }, 1000);
    } catch (error) {
      console.error("Download error:", error);
      alert("Unable to download image. Please try again.");
    }
  }

  const totalImages = projects.reduce(
    (total, project) => total + (project.assetCount || 0),
    0
  );

  const selectedProject = projects.find(
    (project) => String(project.id) === String(projectId)
  );

  // ADMIN DASHBOARD VALUES
  const adminStats = adminData?.dashboard || {};
  const apiUsage = adminData?.api_usage || {};
  const recentActivity = adminData?.recent_activity || [];

  return (
    <div className="app app-container">

      {/* LEFT SIDEBAR */}
      <aside className="sidebar">

        <div className="brand">
          <div className="brand-icon">✦</div>
          <span>
            CREATIVA<span className="brand-ai"> AI</span>
          </span>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <nav className="navigation">
          {navigation.map((item) => (
            <button
              key={item.name}
              className={`nav-item ${
                activePage === item.name ? "active" : ""
              }`}
              onClick={() => setActivePage(item.name)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.name}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">

          <div className="upgrade-card">
            <div className="upgrade-icon">✧</div>
            <h3>Your creative space</h3>
            <p>
              Turn your ideas into something extraordinary.
            </p>
            <button
              className="sidebar-create-button"
              onClick={() => setActivePage("AI Generator")}
            >
              Start creating →
            </button>
          </div>

          <div className="profile">
            <div className="avatar">S</div>
            <div>
              <strong>Creative User</strong>
              <span>Personal Workspace</span>
            </div>
            <span className="profile-menu">⋯</span>
          </div>

        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className="main-content">

        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> {activePage}
          </div>

          <div className="topbar-right">
            <span className="status-dot"></span>
            <span>AI Engine Connected</span>
            <div className="top-avatar">S</div>
          </div>
        </header>

        <div className="page-content">

          {/* DASHBOARD */}
          {activePage === "Dashboard" && (
            <>

              <section className="welcome-section">
                <div>
                  <span className="eyebrow">
                    YOUR CREATIVE STUDIO
                  </span>

                  <h1>
                    Ideas become <span>art.</span>
                  </h1>

                  <p>
                    A space to explore your imagination,
                    create visuals and bring ideas to life.
                  </p>
                </div>

                <button
                  className="primary-button"
                  onClick={() => setActivePage("AI Generator")}
                >
                  ✧ Create new image
                </button>
              </section>

              <section className="stats-grid">

                <div className="stat-card">
                  <span className="stat-icon purple">▣</span>
                  <p>Total Projects</p>
                  <h2>{projects.length}</h2>
                  <span className="stat-caption">
                    Your workspace projects
                  </span>
                </div>

                <div className="stat-card">
                  <span className="stat-icon mint">✧</span>
                  <p>Images Generated</p>
                  <h2>{totalImages}</h2>
                  <span className="stat-caption">
                    Saved across all projects
                  </span>
                </div>

                <div className="stat-card">
                  <span className="stat-icon orange">◷</span>
                  <p>AI Engine</p>
                  <h2 className="engine-text">FLUX AI</h2>
                  <span className="stat-caption">
                    Cloudflare image generation
                  </span>
                </div>

              </section>

              <section className="quick-create">

                <div className="section-heading">
                  <div>
                    <span className="eyebrow">
                      START CREATING
                    </span>
                    <h2>What are you imagining today?</h2>
                    <p>
                      Write down your idea. We'll help bring it to life.
                    </p>
                  </div>

                  <span className="sparkle">✦</span>
                </div>

                <label>SELECT PROJECT</label>

                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                >
                  {projects.map((project) => (
                    <option key={project.id} value={String(project.id)}>
                      {project.name}
                    </option>
                  ))}
                </select>

                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe your idea..."
                />

                <div className="create-footer">
                  <span>✧ Powered by Cloudflare AI</span>

                  <button
                    className="primary-button"
                    disabled={loading || projects.length === 0}
                    onClick={() => {
                      setActivePage("AI Generator");
                      generateImage();
                    }}
                  >
                    {loading ? "Creating..." : "Generate image →"}
                  </button>
                </div>

                {message && (
                  <p className="status-message">{message}</p>
                )}

              </section>

              <section className="recent-section">

                <div className="section-heading">
                  <div>
                    <span className="eyebrow">YOUR WORK</span>
                    <h2>Recent creations</h2>
                    <p>
                      {selectedProject
                        ? `From ${selectedProject.name}`
                        : "Your latest saved images"}
                    </p>
                  </div>

                  <button
                    className="text-button"
                    onClick={() => setActivePage("Gallery")}
                  >
                    View gallery →
                  </button>
                </div>

                {assets.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">✧</div>
                    <h3>Your gallery starts here</h3>
                    <p>
                      Your generated images will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="gallery-grid">
                    {assets.slice(0, 4).map((asset) => (
                      <div className="image-card" key={asset.id}>
                        <img src={asset.url} alt={asset.prompt} />
                        <p>{asset.prompt}</p>
                      </div>
                    ))}
                  </div>
                )}

              </section>

            </>
          )}

          {/* AI GENERATOR */}
          {activePage === "AI Generator" && (
            <section className="generator-page">

              <span className="eyebrow">AI IMAGE STUDIO</span>

              <h1>
                Create your next <span>masterpiece.</span>
              </h1>

              <p className="page-description">
                Generate new concepts or create variations from a reference image.
              </p>

              <div className="generator-layout">

                <div className="generator-panel">

                  <label>SELECT PROJECT</label>

                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                  >
                    {projects.map((project) => (
                      <option key={project.id} value={String(project.id)}>
                        {project.name} (ID: {project.id})
                      </option>
                    ))}
                  </select>

                  <label>GENERATION MODE</label>

                  <div className="generation-mode-switch">
                    <button
                      type="button"
                      className={generationMode === "text" ? "mode-active" : ""}
                      onClick={() => {
                        setGenerationMode("text");
                        setMessage("");
                      }}
                    >
                      ✧ Text to Image
                    </button>

                    <button
                      type="button"
                      className={generationMode === "reference" ? "mode-active" : ""}
                      onClick={() => {
                        setGenerationMode("reference");
                        setMessage("");
                      }}
                    >
                      ▧ Reference Image
                    </button>
                  </div>

                  {generationMode === "reference" && (
                    <div className="reference-upload-area">

                      <label>UPLOAD REFERENCE IMAGE</label>

                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleReferenceChange}
                        disabled={loading}
                      />

                      <p className="stat-caption">
                        PNG, JPG or WEBP. Maximum 10 MB.
                      </p>

                      {referencePreview && (
                        <div className="reference-preview">
                          <img
                            src={referencePreview}
                            alt="Reference preview"
                          />

                          <button
                            type="button"
                            className="text-button"
                            onClick={clearReference}
                            disabled={loading}
                          >
                            ✕ Remove reference
                          </button>
                        </div>
                      )}

                    </div>
                  )}

                  <label>IMAGE DESCRIPTION</label>

                  <textarea
                    className="prompt-input"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={
                      generationMode === "reference"
                        ? "Describe how you want to transform your reference image..."
                        : "Describe your image in detail..."
                    }
                  />

                  <div className="prompt-hint">
                    ✧ {generationMode === "reference"
                      ? "Describe the style, colours and changes while using your reference."
                      : "Be descriptive for better results."}
                  </div>

                  <button
                    className="primary-button generate-button"
                    onClick={generateImage}
                    disabled={loading || projects.length === 0}
                  >
                    {loading
                      ? "Creating your variations..."
                      : generationMode === "reference"
                        ? "✧ Generate 3 Variations"
                        : "✧ Generate 3 Images"}
                  </button>

                  {message && (
                    <p className="status-message">{message}</p>
                  )}

                </div>

                <div className="preview-panel">

                  <div className="preview-heading">
                    GENERATION RESULTS
                  </div>

                  {generatedImages.length > 0 ? (
                    <div className="variation-results">

                      <h3>Your creative variations</h3>

                      <p className="stat-caption">
                        {generatedImages.length} images saved in your project.
                      </p>

                      <div className="variation-grid">
                        {generatedImages.map((asset, index) => (
                          <div className="variation-card" key={asset.id}>
                            <img
                              src={asset.url}
                              alt={`Generated variation ${index + 1}`}
                            />

                            <p>Variation {index + 1}</p>

                            <button
                              className="text-button"
                              onClick={() =>
                                downloadImage(
                                  asset.url,
                                  `creativa-variation-${index + 1}.png`
                                )
                              }
                            >
                              ↓ Download
                            </button>
                          </div>
                        ))}
                      </div>

                    </div>
                  ) : imageUrl ? (
                    <>
                      <img
                        className="generated-image"
                        src={imageUrl}
                        alt="AI generated result"
                      />

                      <button
                        className="primary-button download-button"
                        onClick={() =>
                          downloadImage(
                            imageUrl,
                            `creativa-image-${projectId}.png`
                          )
                        }
                      >
                        ↓ Download image
                      </button>
                    </>
                  ) : (
                    <div className="preview-empty">
                      <div className="preview-sparkle">✧</div>
                      <h3>Your images will appear here</h3>
                      <p>
                        Select a generation mode, enter a prompt and start creating.
                      </p>
                    </div>
                  )}

                </div>

              </div>
            </section>
          )}

          {/* MY PROJECTS */}
          {activePage === "My Projects" && (
            <section className="projects-page">

              <span className="eyebrow">WORKSPACE</span>

              <h1>
                My <span>Projects.</span>
              </h1>

              <p className="page-description">
                Manage your creative projects in one place.
              </p>

              <div className="quick-create project-create-panel">

                <div className="section-heading">
                  <div>
                    <span className="eyebrow">NEW WORKSPACE</span>
                    <h2>Create a new project</h2>
                    <p>
                      Give your next creative idea a place of its own.
                    </p>
                  </div>

                  <span className="sparkle">✦</span>
                </div>

                <form onSubmit={createProject}>

                  <label>PROJECT NAME</label>

                  <input
                    type="text"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    placeholder="Example: Summer Product Campaign"
                    required
                  />

                  <label>PROJECT DESCRIPTION</label>

                  <textarea
                    value={newProjectDescription}
                    onChange={(e) =>
                      setNewProjectDescription(e.target.value)
                    }
                    placeholder="What will you create in this project?"
                  />

                  <button
                    className="primary-button"
                    type="submit"
                    disabled={projectLoading}
                  >
                    {projectLoading
                      ? "Creating project..."
                      : "+ Create Project"}
                  </button>

                </form>

                {projectMessage && (
                  <p className="status-message">{projectMessage}</p>
                )}

              </div>

              <div className="section-heading">
                <div>
                  <span className="eyebrow">YOUR WORKSPACE</span>
                  <h2>All projects ({projects.length})</h2>
                </div>

                <button
                  className="text-button"
                  onClick={loadProjects}
                >
                  ↻ Refresh
                </button>
              </div>

              {projects.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-icon">▣</div>
                  <h3>No projects found</h3>
                  <p>Create your first project above.</p>
                </div>
              ) : (
                <div className="projects-grid">

                  {projects.map((project) => (
                    <div
                      className={`project-card ${
                        String(project.id) === String(projectId)
                          ? "selected-project"
                          : ""
                      }`}
                      key={project.id}
                    >

                      <div className="project-icon">▣</div>

                      <div className="project-details">
                        <h3>{project.name}</h3>

                        <p>
                          {project.description || "No description added."}
                        </p>

                        <div className="project-meta">
                          <span>Project ID: {project.id}</span>
                          <span>
                            {project.assetCount} images
                          </span>
                        </div>

                        <span className="project-date">
                          Created:{" "}
                          {new Date(project.created_at).toLocaleDateString()}
                        </span>
                      </div>

                      <div className="project-actions">

                        {String(project.id) === String(projectId) && (
                          <span className="project-status">Active</span>
                        )}

                        <button
                          className="text-button"
                          onClick={() => {
                            setProjectId(String(project.id));
                            setActivePage("Gallery");
                          }}
                        >
                          Open project →
                        </button>

                        <button
                          className="text-button"
                          onClick={() => {
                            setProjectId(String(project.id));
                            setActivePage("AI Generator");
                            setImageUrl("");
                            setMessage("");
                          }}
                        >
                          Create image ✧
                        </button>

                      </div>

                    </div>
                  ))}

                </div>
              )}

            </section>
          )}

          {/* GALLERY */}
          {activePage === "Gallery" && (
            <section>

              <span className="eyebrow">YOUR CREATIONS</span>

              <h1>
                Image <span>Gallery.</span>
              </h1>

              <p className="page-description">
                All saved creations from your selected project.
              </p>

              <label>SELECT PROJECT</label>

              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                {projects.map((project) => (
                  <option key={project.id} value={String(project.id)}>
                    {project.name}
                  </option>
                ))}
              </select>

              <div className="quick-create">

                <div className="section-heading">
                  <div>
                    <span className="eyebrow">ADD YOUR OWN ASSETS</span>
                    <h2>Upload your image</h2>
                    <p>
                      Add an existing image to the selected project.
                    </p>
                  </div>
                  <span className="sparkle">＋</span>
                </div>

                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={uploadAsset}
                  disabled={uploading || !projectId}
                />

                <p className="stat-caption">
                  Supported formats: PNG, JPG and WEBP.
                </p>

                {uploading && (
                  <p className="status-message">
                    Uploading your image...
                  </p>
                )}

                {uploadMessage && (
                  <p className="status-message">
                    {uploadMessage}
                  </p>
                )}

              </div>

              {assets.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-icon">▦</div>
                  <h3>No images in this project yet</h3>
                  <p>
                    Upload an image or generate one to build your gallery.
                  </p>

                  <button
                    className="primary-button"
                    onClick={() => setActivePage("AI Generator")}
                  >
                    Create an image
                  </button>
                </div>
              ) : (
                <div className="gallery-grid">

                  {assets.map((asset) => (
                    <div className="image-card" key={asset.id}>

                      <img
                        src={asset.url}
                        alt={asset.prompt}
                      />

                      <p>{asset.prompt}</p>

                      <span className="stat-caption">
                        Image ID: {asset.id} | Version: {asset.version || 1}
                      </span>

                      {asset.parent_asset_id && (
                        <span className="stat-caption">
                          Parent image #{asset.parent_asset_id}
                        </span>
                      )}

                      {/* REVIEW STATUS */}
                      <div className="review-section">

                        <strong>Review Status</strong>

                        <span
                          className={`review-status ${
                            asset.review_status || "pending"
                          }`}
                        >
                          {(asset.review_status || "pending").toUpperCase()}
                        </span>

                        <textarea
                          value={
                            reviewComments[asset.id] ??
                            asset.review_comment ??
                            ""
                          }
                          onChange={(e) =>
                            setReviewComments((previous) => ({
                              ...previous,
                              [asset.id]: e.target.value,
                            }))
                          }
                          placeholder="Add review comments..."
                          rows={2}
                          disabled={reviewLoadingId === asset.id}
                        />

                        <button
                          className="review-button approve-button"
                          onClick={() =>
                            handleReview(asset.id, "approved")
                          }
                          disabled={reviewLoadingId === asset.id}
                        >
                          {reviewLoadingId === asset.id
                            ? "Updating..."
                            : "✓ Approve"}
                        </button>

                        <button
                          className="review-button reject-button"
                          onClick={() =>
                            handleReview(asset.id, "rejected")
                          }
                          disabled={reviewLoadingId === asset.id}
                        >
                          ✕ Reject
                        </button>

                        <button
                          className="review-button revision-button"
                          onClick={() =>
                            handleReview(asset.id, "revision")
                          }
                          disabled={reviewLoadingId === asset.id}
                        >
                          ↻ Request Revision
                        </button>

                        {asset.review_comment && (
                          <p className="review-comment">
                            Previous comment: {asset.review_comment}
                          </p>
                        )}

                      </div>

                      {/* IMAGE REVISION */}
                      <div className="revision-section">

                        <strong>✧ Create a New Version</strong>

                        <textarea
                          value={revisionPrompts[asset.id] || ""}
                          onChange={(e) =>
                            setRevisionPrompts((previous) => ({
                              ...previous,
                              [asset.id]: e.target.value,
                            }))
                          }
                          placeholder="Describe the changes you want in the revised image..."
                          rows={3}
                          disabled={revisionLoadingId === asset.id}
                        />

                        <button
                          className="primary-button"
                          onClick={() => handleRevision(asset.id)}
                          disabled={revisionLoadingId === asset.id}
                        >
                          {revisionLoadingId === asset.id
                            ? "Generating revision..."
                            : "✧ Generate Revision"}
                        </button>

                        <button
                          className="text-button"
                          onClick={() => handleVersionHistory(asset.id)}
                          disabled={historyLoadingId === asset.id}
                        >
                          {historyLoadingId === asset.id
                            ? "Loading history..."
                            : expandedHistoryId === asset.id
                              ? "Hide Version History ↑"
                              : "View Version History ↓"}
                        </button>

                        {expandedHistoryId === asset.id && (
                          <div className="version-history-panel">

                            <h3>Image Version History</h3>

                            {versionHistory[asset.id]?.length > 0 ? (
                              versionHistory[asset.id].map((version) => (
                                <div
                                  className="version-history-item"
                                  key={version.id}
                                >

                                  <img
                                    src={`${API_BASE}${version.file_path}`}
                                    alt={`Version ${version.version || 1}`}
                                  />

                                  <div className="version-details">
                                    <strong>
                                      Version {version.version || 1}
                                    </strong>

                                    <span>
                                      Image ID: {version.id}
                                    </span>

                                    <span>
                                      Status: {(version.review_status || "pending").toUpperCase()}
                                    </span>

                                    <p>
                                      {version.prompt || version.filename}
                                    </p>

                                    <button
                                      className="text-button"
                                      onClick={() =>
                                        downloadImage(
                                          `${API_BASE}${version.file_path}`,
                                          `creativa-version-${version.version || 1}.png`
                                        )
                                      }
                                    >
                                      ↓ Download version
                                    </button>
                                  </div>

                                </div>
                              ))
                            ) : (
                              <p className="stat-caption">
                                No versions found.
                              </p>
                            )}

                          </div>
                        )}

                      </div>

                      <button
                        className="text-button"
                        onClick={() =>
                          downloadImage(
                            asset.url,
                            `creativa-image-${asset.id}${asset.file_path.substring(asset.file_path.lastIndexOf("."))}`
                          )
                        }
                      >
                        ↓ Download
                      </button>

                    </div>
                  ))}

                </div>
              )}

              {reviewMessage && (
                <p className="status-message">{reviewMessage}</p>
              )}

              {revisionMessage && (
                <p className="status-message">{revisionMessage}</p>
              )}

            </section>
          )}

          {/* ADMIN DASHBOARD */}
          {activePage === "Admin Dashboard" && (
            <section className="admin-page">

              <div className="welcome-section">
                <div>
                  <span className="eyebrow">
                    CREATIVA AI MANAGEMENT
                  </span>

                  <h1>
                    Admin <span>Dashboard.</span>
                  </h1>

                  <p>
                    Monitor users, projects, generation jobs and API activity.
                  </p>
                </div>

                <button
                  className="primary-button"
                  onClick={loadAdminDashboard}
                  disabled={adminLoading}
                >
                  {adminLoading ? "Refreshing..." : "↻ Refresh Data"}
                </button>
              </div>

              {adminLoading && !adminData && (
                <div className="empty-state">
                  <h3>Loading dashboard...</h3>
                  <p>Fetching your platform statistics.</p>
                </div>
              )}

              {adminError && (
                <div className="quick-create">
                  <p className="status-message">
                    {adminError}
                  </p>
                  <button
                    className="primary-button"
                    onClick={loadAdminDashboard}
                  >
                    Try Again
                  </button>
                </div>
              )}

              {adminData && (
                <>

                  {/* MAIN STATISTICS */}
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">PLATFORM OVERVIEW</span>
                      <h2>System Statistics</h2>
                      <p>Live information from the project database.</p>
                    </div>
                  </div>

                  <div className="stats-grid admin-stats-grid">

                    <div className="stat-card">
                      <span className="stat-icon purple">♙</span>
                      <p>Total Users</p>
                      <h2>{adminStats.total_users ?? 0}</h2>
                      <span className="stat-caption">
                        Registered users
                      </span>
                    </div>

                    <div className="stat-card">
                      <span className="stat-icon mint">▣</span>
                      <p>Total Projects</p>
                      <h2>{adminStats.total_projects ?? 0}</h2>
                      <span className="stat-caption">
                        Created workspaces
                      </span>
                    </div>

                    <div className="stat-card">
                      <span className="stat-icon orange">✧</span>
                      <p>Generated Images</p>
                      <h2>{adminStats.total_generated_images ?? 0}</h2>
                      <span className="stat-caption">
                        Saved generated assets
                      </span>
                    </div>

                    <div className="stat-card">
                      <span className="stat-icon purple">◷</span>
                      <p>Total Generation Jobs</p>
                      <h2>{adminStats.total_generation_jobs ?? 0}</h2>
                      <span className="stat-caption">
                        All generation requests
                      </span>
                    </div>

                  </div>

                  {/* JOB STATUS */}
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">JOB MONITORING</span>
                      <h2>Generation Job Status</h2>
                      <p>Monitor completed, failed and queued jobs.</p>
                    </div>
                  </div>

                  <div className="stats-grid">

                    <div className="stat-card">
                      <span className="stat-icon mint">✓</span>
                      <p>Completed Jobs</p>
                      <h2>{adminStats.completed_jobs ?? 0}</h2>
                      <span className="stat-caption">
                        Successfully completed
                      </span>
                    </div>

                    <div className="stat-card">
                      <span className="stat-icon orange">✕</span>
                      <p>Failed Jobs</p>
                      <h2>{adminStats.failed_jobs ?? 0}</h2>
                      <span className="stat-caption">
                        Jobs with errors
                      </span>
                    </div>

                    <div className="stat-card">
                      <span className="stat-icon purple">◷</span>
                      <p>Queued Jobs</p>
                      <h2>{adminStats.queued_jobs ?? 0}</h2>
                      <span className="stat-caption">
                        Waiting or pending jobs
                      </span>
                    </div>

                  </div>

                  {/* API USAGE */}
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">API MONITORING</span>
                      <h2>API Usage Overview</h2>
                      <p>
                        Recorded image-generation requests through Cloudflare.
                      </p>
                    </div>
                  </div>

                  <div className="quick-create admin-api-panel">

                    <div className="admin-api-header">
                      <div>
                        <span className="stat-caption">
                          API PROVIDER
                        </span>
                        <h2>{apiUsage.provider || "Cloudflare"}</h2>
                      </div>

                      <span className="review-status approved">
                        Connected
                      </span>
                    </div>

                    <div className="stats-grid">

                      <div className="stat-card">
                        <p>Total API Requests</p>
                        <h2>{apiUsage.total_requests ?? 0}</h2>
                      </div>

                      <div className="stat-card">
                        <p>Successful Requests</p>
                        <h2>{apiUsage.successful_requests ?? 0}</h2>
                      </div>

                      <div className="stat-card">
                        <p>Failed Requests</p>
                        <h2>{apiUsage.failed_requests ?? 0}</h2>
                      </div>

                      <div className="stat-card">
                        <p>Queued Requests</p>
                        <h2>{apiUsage.queued_requests ?? 0}</h2>
                      </div>

                    </div>

                    <p className="stat-caption">
                      {apiUsage.note ||
                        "Usage is based on recorded API request data."}
                    </p>

                  </div>

                  {/* RECENT GENERATION ACTIVITY */}
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">LATEST ACTIVITY</span>
                      <h2>Recent Generation Activity</h2>
                      <p>
                        Latest generation requests across all projects.
                      </p>
                    </div>
                  </div>

                  {recentActivity.length === 0 ? (
                    <div className="empty-state">
                      <h3>No recent activity</h3>
                      <p>Generation activity will appear here.</p>
                    </div>
                  ) : (
                    <div className="quick-create admin-activity-panel">

                      {recentActivity.map((activity) => (
                        <div
                          className="admin-activity-item"
                          key={activity.job_id}
                        >

                          <div className="admin-activity-icon">
                            ✧
                          </div>

                          <div className="admin-activity-details">

                            <strong>
                              Job #{activity.job_id}
                            </strong>

                            <p>
                              {activity.prompt}
                            </p>

                            <span className="stat-caption">
                              {activity.project_name} · Project #{activity.project_id}
                            </span>

                            <span className="stat-caption">
                              {activity.created_at
                                ? new Date(activity.created_at).toLocaleString()
                                : "Date unavailable"}
                            </span>

                            {activity.error_message && (
                              <p className="status-message">
                                {activity.error_message}
                              </p>
                            )}

                          </div>

                          <span
                            className={`review-status ${
                              activity.status === "completed"
                                ? "approved"
                                : activity.status === "failed"
                                  ? "rejected"
                                  : "pending"
                            }`}
                          >
                            {(activity.status || "unknown").toUpperCase()}
                          </span>

                        </div>
                      ))}

                    </div>
                  )}

                  <div className="stat-caption admin-footer-note">
                    CREATIVA AI · Admin monitoring overview
                  </div>

                </>
              )}

            </section>
          )}

        </div>
      </main>
    </div>
  );
}

export default App;
